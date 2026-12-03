// ============================================================
// POST /api/public/whatsapp/template
//
// Server-to-server: another system asks this account to send ONE
// approved template to ONE phone through the account's own WhatsApp
// number. The contact and the conversation are found or created, and
// the message is stored like any automation send, so it shows up in
// the inbox and the customer's reply lands in the same thread.
//
// First caller: the Controlojas Hotmart webhook, which sends the
// "account created" notice to a buyer right after creating the account.
//
// Security model
//   - `Authorization: Bearer <key>`. Keys exist only in the server env
//     (TEMPLATE_SEND_KEYS, hashed), each pinned to one account and to
//     an explicit list of template names. See
//     src/lib/integrations/template-send.ts for why the lead-intake
//     token is NOT reused here.
//   - No session, no account id in the URL or body: the key decides
//     the account.
//   - Rate limited per key.
//   - Only templates the account has APPROVED are sent.
//   - The same template to the same contact is sent at most once per
//     24 h: a retry from the caller answers `duplicate: true` and
//     sends nothing.
//   - Phone, e-mail and name are never logged.
// ============================================================

import { NextResponse } from 'next/server'

import { supabaseAdmin } from '@/lib/automations/admin-client'
import { engineSendTemplate } from '@/lib/automations/meta-send'
import { findExistingContact, isUniqueViolation } from '@/lib/contacts/dedupe'
import {
  bearerToken,
  countBodyVariables,
  parseTemplateSendKeys,
  resolveTemplateSendKey,
  validateTemplateSendBody,
} from '@/lib/integrations/template-send'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'

export const dynamic = 'force-dynamic'

const DEDUPE_WINDOW_MS = 24 * 60 * 60 * 1000

const fail = (status: number, code: string, error: string, extra: Record<string, unknown> = {}) =>
  NextResponse.json({ ok: false, code, error, ...extra }, { status })

export async function POST(request: Request) {
  const keys = parseTemplateSendKeys(process.env.TEMPLATE_SEND_KEYS)
  if (keys.length === 0) return fail(503, 'not_configured', 'External template send is not configured.')

  const key = resolveTemplateSendKey(bearerToken(request.headers.get('authorization')), keys)
  if (!key) return fail(401, 'unauthorized', 'Unauthorized')

  const limit = checkRateLimit(`template-send:${key.hash}`, RATE_LIMITS.externalTemplateSend)
  if (!limit.success) return rateLimitResponse(limit)

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return fail(400, 'invalid_json', 'Invalid JSON body')
  }

  const parsed = validateTemplateSendBody(body)
  if (!parsed.ok) return fail(400, 'invalid_body', parsed.error)
  const input = parsed.value

  if (!key.templates.includes(input.template)) {
    return fail(403, 'template_not_allowed', 'This key cannot send that template.')
  }

  const db = supabaseAdmin()
  const accountId = key.accountId

  try {
    const { data: template, error: templateErr } = await db
      .from('message_templates')
      .select('status, body_text')
      .eq('account_id', accountId)
      .eq('name', input.template)
      .eq('language', input.language)
      .limit(1)
      .maybeSingle()
    if (templateErr) throw new Error(`template lookup: ${templateErr.message}`)
    if (!template) return fail(404, 'template_not_found', 'Template not found for this account and language.')
    if (template.status !== 'APPROVED') {
      return fail(409, 'template_not_approved', 'Template is not approved by Meta yet.', {
        status: template.status ?? null,
      })
    }
    const expected = countBodyVariables(String(template.body_text ?? ''))
    if (expected !== input.params.length) {
      return fail(400, 'params_mismatch', `Template expects ${expected} param(s), got ${input.params.length}.`)
    }

    // Same number + audit owner the inbound webhook uses: the
    // account's primary WhatsApp config.
    const { data: config, error: configErr } = await db
      .from('whatsapp_config')
      .select('user_id')
      .eq('account_id', accountId)
      .eq('is_primary', true)
      .maybeSingle()
    if (configErr) throw new Error(`config lookup: ${configErr.message}`)
    if (!config?.user_id) return fail(409, 'whatsapp_not_configured', 'WhatsApp is not configured for this account.')
    const ownerUserId = config.user_id as string

    const { data: ownerProfile } = await db
      .from('profiles')
      .select('id')
      .eq('user_id', ownerUserId)
      .maybeSingle()
    const ownerProfileId = (ownerProfile?.id as string | undefined) ?? null

    // Contact: find by phone (same matching as the inbound webhook) or create.
    let contact = await findExistingContact(db, accountId, input.phone)
    if (!contact) {
      const { data: created, error: createErr } = await db
        .from('contacts')
        .insert({
          account_id: accountId,
          user_id: ownerUserId,
          owner_id: ownerProfileId,
          phone: input.phone,
          name: input.name || input.phone,
          email: input.email,
        })
        .select()
        .single()
      if (createErr) {
        if (!isUniqueViolation(createErr)) throw new Error(`contact insert: ${createErr.message}`)
        contact = await findExistingContact(db, accountId, input.phone)
        if (!contact) throw new Error('contact insert raced and could not be re-read')
      } else {
        contact = created
      }
    } else if (input.email && !contact.email) {
      await db.from('contacts').update({ email: input.email }).eq('id', contact.id)
    }
    const contactId = contact!.id as string

    // Conversation: one per contact per account.
    const { data: existingConv, error: convErr } = await db
      .from('conversations')
      .select('id')
      .eq('account_id', accountId)
      .eq('contact_id', contactId)
      .limit(1)
      .maybeSingle()
    if (convErr) throw new Error(`conversation lookup: ${convErr.message}`)
    let conversationId = existingConv?.id as string | undefined
    if (!conversationId) {
      const { data: newConv, error: newConvErr } = await db
        .from('conversations')
        .insert({
          account_id: accountId,
          user_id: ownerUserId,
          assigned_agent_id: ownerProfileId,
          contact_id: contactId,
        })
        .select('id')
        .single()
      if (newConvErr || !newConv) throw new Error(`conversation insert: ${newConvErr?.message ?? 'no row'}`)
      conversationId = newConv.id as string
    }

    // Retry guard: the caller may repeat the request after a timeout.
    const since = new Date(Date.now() - DEDUPE_WINDOW_MS).toISOString()
    const { data: already, error: dupErr } = await db
      .from('messages')
      .select('message_id')
      .eq('conversation_id', conversationId)
      .eq('content_type', 'template')
      .eq('template_name', input.template)
      .gte('created_at', since)
      .limit(1)
    if (dupErr) throw new Error(`duplicate check: ${dupErr.message}`)
    if (already && already.length > 0) {
      return NextResponse.json({
        ok: true,
        duplicate: true,
        message_id: already[0].message_id ?? null,
        contact_id: contactId,
        conversation_id: conversationId,
      })
    }

    let messageId: string
    try {
      const sent = await engineSendTemplate({
        accountId,
        userId: ownerUserId,
        conversationId,
        contactId,
        templateName: input.template,
        language: input.language,
        params: input.params,
      })
      messageId = sent.whatsapp_message_id
    } catch (err) {
      // Meta refused the send (or the number is not ready). The reason
      // goes back to the caller, who decides what to do with it.
      const reason = err instanceof Error ? err.message : String(err)
      if (reason.startsWith('sent to Meta but')) {
        // Meta accepted the message; only the inbox row failed. Telling
        // the caller it failed would invite a second, duplicate send.
        console.error('[template-send] sent, but not stored in the inbox, for account', accountId)
        return NextResponse.json({
          ok: true,
          duplicate: false,
          message_id: null,
          stored: false,
          contact_id: contactId,
          conversation_id: conversationId,
        })
      }
      console.error('[template-send] send failed for account', accountId, '-', reason)
      return fail(502, 'send_failed', reason, { contact_id: contactId, conversation_id: conversationId })
    }

    return NextResponse.json({
      ok: true,
      duplicate: false,
      message_id: messageId,
      contact_id: contactId,
      conversation_id: conversationId,
    })
  } catch (err) {
    console.error('[template-send] unexpected error:', err instanceof Error ? err.message : err)
    return fail(500, 'internal_error', 'Failed to send template')
  }
}
