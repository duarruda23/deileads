// ============================================================
// External template send — pure helpers (no Supabase, no network).
//
// Backs POST /api/public/whatsapp/template: a server-to-server call
// that lets another system (e.g. the Controlojas Hotmart webhook) ask
// this account to send ONE approved template to ONE phone, through
// the account's own WhatsApp number, so the message lands in the
// inbox like any other.
//
// Why a separate secret instead of the lead-intake token: intake
// tokens are pasted into landing-page forms, so they are effectively
// public. A token that can make the account send WhatsApp messages
// must never live in a browser. Keys are therefore configured only in
// the server env, hashed, and each one is pinned to one account and
// to an explicit list of template names.
//
// Env: TEMPLATE_SEND_KEYS, a JSON object keyed by the SHA-256 hex of
// the plaintext key:
//   { "<sha256 hex>": { "account_id": "<uuid>", "templates": ["name"] } }
// ============================================================

import { createHash, timingSafeEqual } from 'node:crypto'

import { isValidE164, sanitizePhoneForMeta } from '@/lib/whatsapp/phone-utils'

export interface TemplateSendKey {
  /** SHA-256 hex of the plaintext key — safe to use as a rate-limit bucket. */
  hash: string
  accountId: string
  templates: string[]
}

export const TEMPLATE_SEND_LIMITS = {
  maxParams: 10,
  paramMaxLength: 200,
  nameMaxLength: 120,
  emailMaxLength: 254,
} as const

const SHA256_HEX = /^[a-f0-9]{64}$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const TEMPLATE_NAME = /^[a-z0-9_]{1,512}$/
const LANGUAGE = /^[a-z]{2}(_[A-Z]{2})?$/

export function hashTemplateSendKey(key: string): string {
  return createHash('sha256').update(key).digest('hex')
}

/** Parse TEMPLATE_SEND_KEYS. Malformed entries are dropped, never thrown. */
export function parseTemplateSendKeys(raw: string | undefined): TemplateSendKey[] {
  if (!raw?.trim()) return []
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return []
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return []

  const keys: TemplateSendKey[] = []
  for (const [hash, value] of Object.entries(parsed as Record<string, unknown>)) {
    if (!SHA256_HEX.test(hash) || !value || typeof value !== 'object') continue
    const v = value as { account_id?: unknown; templates?: unknown }
    if (typeof v.account_id !== 'string' || !UUID.test(v.account_id)) continue
    if (!Array.isArray(v.templates)) continue
    const templates = v.templates.filter(
      (t): t is string => typeof t === 'string' && TEMPLATE_NAME.test(t),
    )
    if (templates.length === 0) continue
    keys.push({ hash, accountId: v.account_id, templates })
  }
  return keys
}

/** Match a presented plaintext key against the configured ones. */
export function resolveTemplateSendKey(
  presented: string | null | undefined,
  keys: TemplateSendKey[],
): TemplateSendKey | null {
  if (!presented) return null
  const presentedHash = Buffer.from(hashTemplateSendKey(presented), 'hex')
  let match: TemplateSendKey | null = null
  for (const key of keys) {
    // Compare every entry (no early exit) so timing doesn't reveal position.
    if (timingSafeEqual(presentedHash, Buffer.from(key.hash, 'hex'))) match = key
  }
  return match
}

export function bearerToken(header: string | null): string | null {
  return header?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim() || null
}

export interface TemplateSendRequest {
  phone: string
  name: string | null
  email: string | null
  template: string
  language: string
  params: string[]
}

export type TemplateSendValidation =
  | { ok: true; value: TemplateSendRequest }
  | { ok: false; error: string }

/**
 * Validate the request body. `phone` must already be a full
 * international number (country code included) — this endpoint does
 * not guess a country, the caller knows where its customers are.
 */
export function validateTemplateSendBody(body: unknown): TemplateSendValidation {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'Body must be a JSON object.' }
  }
  const b = body as Record<string, unknown>

  if (typeof b.template !== 'string' || !TEMPLATE_NAME.test(b.template)) {
    return { ok: false, error: 'template is required (lowercase letters, digits, underscore).' }
  }

  const language = b.language === undefined ? 'pt_BR' : b.language
  if (typeof language !== 'string' || !LANGUAGE.test(language)) {
    return { ok: false, error: 'language must look like pt_BR or en.' }
  }

  if (typeof b.phone !== 'string') {
    return { ok: false, error: 'phone is required.' }
  }
  const phone = sanitizePhoneForMeta(b.phone)
  if (!isValidE164(phone) || phone.length < 10) {
    return { ok: false, error: 'phone must be a full international number (digits, with country code).' }
  }

  const rawParams = b.params === undefined ? [] : b.params
  if (!Array.isArray(rawParams) || rawParams.length > TEMPLATE_SEND_LIMITS.maxParams) {
    return { ok: false, error: `params must be an array of up to ${TEMPLATE_SEND_LIMITS.maxParams} strings.` }
  }
  const params: string[] = []
  for (const p of rawParams) {
    if (typeof p !== 'string') return { ok: false, error: 'params must be strings.' }
    // Meta rejects template variables with line breaks, tabs or runs of spaces.
    const clean = p.replace(/\s+/g, ' ').trim()
    if (!clean) return { ok: false, error: 'params cannot be empty.' }
    if (clean.length > TEMPLATE_SEND_LIMITS.paramMaxLength) {
      return { ok: false, error: `each param is limited to ${TEMPLATE_SEND_LIMITS.paramMaxLength} chars.` }
    }
    params.push(clean)
  }

  const text = (v: unknown, max: number): string | null => {
    if (typeof v !== 'string') return null
    const t = v.replace(/\s+/g, ' ').trim()
    return t ? t.slice(0, max) : null
  }

  return {
    ok: true,
    value: {
      phone,
      name: text(b.name, TEMPLATE_SEND_LIMITS.nameMaxLength),
      email: text(b.email, TEMPLATE_SEND_LIMITS.emailMaxLength)?.toLowerCase() ?? null,
      template: b.template,
      language,
      params,
    },
  }
}

/** How many {{N}} variables a template body declares. */
export function countBodyVariables(bodyText: string): number {
  const seen = new Set<string>()
  for (const m of bodyText.matchAll(/\{\{(\d+)\}\}/g)) seen.add(m[1])
  return seen.size
}
