// Regras puras do atendimento por IA e do follow-up. Sem banco, sem rede.
// Testes: src/lib/ai-agent/rules.test.ts (vitest).

export const HOUR_MS = 60 * 60 * 1000
export const DAY_MS = 24 * HOUR_MS
export const WINDOW_MS = 24 * HOUR_MS

/** Cadência "lead parou de responder" (plano da Velar, 04/12/2026). */
export interface CadenceStep {
  step: number
  /** Tempo desde a última mensagem nossa (passo 1) ou desde o passo anterior. */
  afterMs: number
  /** Como o passo foi pensado: dentro da janela (texto) ou fora (modelo). */
  planned: 'free_text' | 'template'
}

export const CADENCE_SEM_RESPOSTA: CadenceStep[] = [
  { step: 1, afterMs: 2 * HOUR_MS, planned: 'free_text' },
  { step: 2, afterMs: 18 * HOUR_MS, planned: 'free_text' }, // 20 h após a última mensagem
  { step: 3, afterMs: 28 * HOUR_MS, planned: 'template' }, // 2 dias
  { step: 4, afterMs: 3 * DAY_MS, planned: 'template' }, // 5 dias
  { step: 5, afterMs: 5 * DAY_MS, planned: 'template' }, // 10 dias, encerra
]

export function cadenceStep(step: number): CadenceStep | null {
  return CADENCE_SEM_RESPOSTA.find((s) => s.step === step) ?? null
}

/** Escala de tempo válida (1 = real; menor = demonstração). */
export function normalizeScale(scale: unknown): number {
  const n = Number(scale)
  if (!Number.isFinite(n) || n <= 0 || n > 1) return 1
  return n
}

export function scaled(ms: number, scale: number): number {
  return Math.max(1000, Math.round(ms * normalizeScale(scale)))
}

/**
 * Regra da janela de 24 h, numa função só.
 * - Dentro da janela (última mensagem DO CLIENTE há menos de 24 h): texto livre.
 * - Fora da janela: só modelo aprovado pela Meta.
 * - Fora da janela e sem modelo aprovado: não envia; fica na fila com o motivo.
 */
export type SendDecision =
  | { kind: 'free_text' }
  | { kind: 'template'; template: string }
  | { kind: 'wait'; reason: string }

export function decideSend(p: {
  now: Date
  lastCustomerMessageAt: Date | null
  scale?: number
  /** Modelos candidatos para este passo, em ordem de preferência. */
  templates: string[]
  /** Nomes de modelos com status APPROVED na conta. */
  approvedTemplates: Set<string>
}): SendDecision {
  const window = scaled(WINDOW_MS, p.scale ?? 1)
  const insideWindow = p.lastCustomerMessageAt !== null && p.now.getTime() - p.lastCustomerMessageAt.getTime() < window
  if (insideWindow) return { kind: 'free_text' }
  const approved = p.templates.find((t) => p.approvedTemplates.has(t))
  if (approved) return { kind: 'template', template: approved }
  if (p.templates.length === 0) return { kind: 'wait', reason: 'fora da janela de 24 h e sem modelo configurado para este passo' }
  return { kind: 'wait', reason: `fora da janela de 24 h e o modelo ${p.templates[0]} não está aprovado pela Meta` }
}

/** Horário comercial: { tz, days: { "1": [8, 19], ..., "6": [8, 13] } } (0 = domingo). */
export interface BusinessHours {
  tz?: string
  days?: Record<string, [number, number]>
}

/** Hora e dia da semana no fuso dado. */
function localParts(d: Date, tz: string): { weekday: number; hour: number; minute: number } {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(d)
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? ''
  const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday'))
  return { weekday, hour: Number(get('hour')), minute: Number(get('minute')) }
}

export function isBusinessTime(d: Date, bh: BusinessHours | null | undefined): boolean {
  if (!bh?.days || Object.keys(bh.days).length === 0) return true
  const { weekday, hour, minute } = localParts(d, bh.tz || 'America/Recife')
  const range = bh.days[String(weekday)]
  if (!range) return false
  const h = hour + minute / 60
  return h >= range[0] && h < range[1]
}

/**
 * Próximo momento comercial a partir de `d` (o próprio `d` se já for). Anda de 15 em 15 min, no máximo 8 dias.
 * Com escala de demonstração (< 1) o horário comercial não se aplica.
 */
export function nextBusinessTime(d: Date, bh: BusinessHours | null | undefined, scale = 1): Date {
  if (normalizeScale(scale) < 1) return d
  let t = new Date(d)
  for (let i = 0; i < 8 * 24 * 4; i++) {
    if (isBusinessTime(t, bh)) return t
    t = new Date(t.getTime() + 15 * 60 * 1000)
  }
  return d
}

/** "parar", "sair", "PARE", "sair da lista"... marca o contato e bloqueia IA e follow-up. */
export function isOptOut(text: string | null | undefined): boolean {
  const t = (text ?? '').trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  return /^(parar|pare|sair|stop|cancelar|descadastrar)(\s+(da lista|de receber|mensagens?))?[.!]*$/.test(t)
}

/** Linha da conversa pela mensagem de entrada (palavras-chave de cada linha). */
export function detectLine(
  text: string | null | undefined,
  lines: Record<string, { entry_keywords?: string[] }>,
  fallback: string | null,
): string | null {
  const t = (text ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  for (const [key, cfg] of Object.entries(lines)) {
    for (const kw of cfg.entry_keywords ?? []) {
      const k = kw.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
      if (k && t.includes(k)) return key
    }
  }
  return fallback
}

/** Motivos fixos de passagem para humano (ferramenta do modelo). */
export const HANDOFF_REASONS = ['quer_agendar', 'duvida_clinica', 'reclamacao', 'pediu_pessoa', 'fora_do_escopo'] as const
export type HandoffReason = (typeof HANDOFF_REASONS)[number]

export const HANDOFF_LABELS: Record<HandoffReason, string> = {
  quer_agendar: 'Quer agendar',
  duvida_clinica: 'Dúvida clínica',
  reclamacao: 'Reclamação',
  pediu_pessoa: 'Pediu para falar com uma pessoa',
  fora_do_escopo: 'Fora do escopo',
}

export function isHandoffReason(v: unknown): v is HandoffReason {
  return typeof v === 'string' && (HANDOFF_REASONS as readonly string[]).includes(v)
}
