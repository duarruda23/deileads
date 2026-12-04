// Tela "IA de autoatendimento", aba Demonstração: leitura do estado e ações (simular paciente, aprovar/descartar rascunho, assumir/devolver
// conversa, processar a fila agora). Só para membro da conta com 'ai_agent' em beta_features.
import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/automations/admin-client'
import { aiCaller } from '@/lib/ai-agent/access'
import { approveDraft, discardDraft, processFollowupQueue, setConversationState } from '@/lib/ai-agent/engine'
import { createFictitiousLead, simulateInbound } from '@/lib/ai-agent/simulator'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const db = () => supabaseAdmin()

export async function GET(request: Request) {
  const me = await aiCaller()
  if (!me) return NextResponse.json({ error: 'sem acesso' }, { status: 403 })
  const selected = new URL(request.url).searchParams.get('conversation')

  const [{ data: settings }, { data: convs }, { data: drafts }, { data: jobs }] = await Promise.all([
    db().from('ai_agent_settings').select('enabled, mode, model, followup_time_scale, lines, default_line').eq('account_id', me.accountId).maybeSingle(),
    db()
      .from('conversations')
      .select('id, ai_line, ai_state, ai_handoff_reason, ai_handoff_note, last_message_text, last_message_at, contact:contacts(name, phone, opted_out_at)')
      .eq('account_id', me.accountId)
      .order('last_message_at', { ascending: false, nullsFirst: false })
      .limit(50),
    db().from('ai_drafts').select('id, conversation_id, content, status, handoff_reason, handoff_note, error, created_at').eq('account_id', me.accountId).order('created_at', { ascending: false }).limit(100),
    db()
      .from('followup_jobs')
      .select('id, conversation_id, step, due_at, state, send_kind, reason, created_at, updated_at')
      .eq('account_id', me.accountId)
      .order('created_at', { ascending: false })
      .limit(100),
  ])

  const convIds = (convs ?? []).map((c) => c.id)
  const { data: deals } = convIds.length
    ? await db().from('deals').select('conversation_id, stage:pipeline_stages(name)').in('conversation_id', convIds)
    : { data: [] }

  let messages: unknown[] = []
  if (selected && convIds.includes(selected)) {
    const { data } = await db()
      .from('messages')
      .select('id, sender_type, content_type, content_text, template_name, message_id, created_at')
      .eq('conversation_id', selected)
      .order('created_at', { ascending: true })
      .limit(200)
    messages = data ?? []
  }

  type LineCfg = { label?: string; price_table?: { item: string; price: string }[]; price_note?: string }
  const rawLines = (settings?.lines ?? {}) as Record<string, LineCfg>
  const lines = Object.fromEntries(Object.entries(rawLines).map(([k, v]) => [k, v.label ?? k]))
  const prices = Object.fromEntries(
    Object.entries(rawLines).map(([k, v]) => [k, { table: v.price_table ?? [], note: v.price_note ?? null }]),
  )
  return NextResponse.json({
    settings: settings
      ? { enabled: settings.enabled, mode: settings.mode, model: settings.model, scale: Number(settings.followup_time_scale), lines, prices, defaultLine: settings.default_line }
      : null,
    dryRun: process.env.WHATSAPP_SEND_DRY_RUN === 'true',
    aiKey: !!process.env.ANTHROPIC_API_KEY,
    conversations: convs ?? [],
    stages: Object.fromEntries((deals ?? []).map((d: any) => [d.conversation_id, d.stage?.name ?? null])),
    drafts: drafts ?? [],
    jobs: jobs ?? [],
    messages,
  })
}

export async function POST(request: Request) {
  const me = await aiCaller()
  if (!me) return NextResponse.json({ error: 'sem acesso' }, { status: 403 })
  let body: Record<string, unknown>
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'JSON inválido' }, { status: 400 })
  }
  const str = (k: string) => (typeof body[k] === 'string' ? (body[k] as string) : '')

  switch (body.action) {
    case 'new_lead': {
      const lead = await createFictitiousLead({ accountId: me.accountId, authUserId: me.authUserId, name: str('name') || 'Paciente' })
      if ('error' in lead) return NextResponse.json(lead, { status: 500 })
      if (!str('text')) return NextResponse.json(lead)
      const r = await simulateInbound({ accountId: me.accountId, conversationId: lead.conversationId, text: str('text') })
      return NextResponse.json({ ...lead, ...r })
    }
    case 'simulate': {
      const r = await simulateInbound({ accountId: me.accountId, conversationId: str('conversationId'), text: str('text') })
      return NextResponse.json(r, { status: 'error' in r ? 400 : 200 })
    }
    case 'approve': {
      const r = await approveDraft({ accountId: me.accountId, draftId: str('draftId'), profileId: me.profileId, editedText: str('text') || null })
      return NextResponse.json(r, { status: r.ok ? 200 : 409 })
    }
    case 'discard':
      await discardDraft({ accountId: me.accountId, draftId: str('draftId'), profileId: me.profileId })
      return NextResponse.json({ ok: true })
    case 'state': {
      const state = str('state') === 'ai' ? 'ai' : 'human'
      return NextResponse.json(await setConversationState({ accountId: me.accountId, conversationId: str('conversationId'), state }))
    }
    case 'process_queue':
      return NextResponse.json({ results: await processFollowupQueue({ accountId: me.accountId }) })
    default:
      return NextResponse.json({ error: 'ação desconhecida' }, { status: 400 })
  }
}
