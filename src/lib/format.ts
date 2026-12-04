// Formatação de datas, números, moeda e telefone por instalação.
//
// Na instalação da Clínica Velar (NEXT_PUBLIC_BRAND=velar) tudo sai no padrão Brasil:
// pt-BR, fuso America/Recife, dd/mm/aaaa, 24 h, R$ 1.490,00, 12,5%, +55 (81) 9 9999-9999.
// Sem a variável (Deileads), as funções mantêm o comportamento de antes: idioma e fuso do navegador.
//
// As funções "...With" são puras e recebem a configuração explícita, para os testes não dependerem
// da variável de ambiente lida em build.
import { ptBR } from 'date-fns/locale'
import type { Locale as DateFnsLocale } from 'date-fns'
import { IS_VELAR } from '@/lib/brand'

export interface FormatConfig {
  /** Idioma do Intl. undefined = idioma do navegador. */
  locale: string | undefined
  /** Fuso do Intl. undefined = fuso do navegador. */
  timeZone: string | undefined
  /** Casas decimais da moeda. */
  currencyDecimals: number
}

export const BR_CONFIG: FormatConfig = { locale: 'pt-BR', timeZone: 'America/Recife', currencyDecimals: 2 }
const DEFAULT_CONFIG: FormatConfig = { locale: undefined, timeZone: undefined, currencyDecimals: 0 }

export const FORMAT_CONFIG: FormatConfig = IS_VELAR ? BR_CONFIG : DEFAULT_CONFIG
export const APP_LOCALE = FORMAT_CONFIG.locale
export const APP_TIME_ZONE = FORMAT_CONFIG.timeZone
/** Locale do date-fns (formatDistanceToNow etc.): pt-BR na Velar, inglês no resto. */
export const DATE_FNS_LOCALE: DateFnsLocale | undefined = IS_VELAR ? ptBR : undefined

type DateInput = Date | string | number | null | undefined

function toDate(value: DateInput): Date | null {
  if (value === null || value === undefined || value === '') return null
  // Data sem hora ("2026-12-04"): o JS lê como meia-noite UTC, que em Recife ainda é o dia anterior.
  // Lê ao meio-dia UTC para cair no mesmo dia em qualquer fuso das Américas e da Europa.
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return new Date(`${value}T12:00:00Z`)
  const d = value instanceof Date ? value : new Date(value)
  return Number.isNaN(d.getTime()) ? null : d
}

// ---------- Datas ----------

/** 04/12/2026 */
export function formatDateWith(value: DateInput, cfg: FormatConfig): string {
  const d = toDate(value)
  if (!d) return ''
  return new Intl.DateTimeFormat(cfg.locale, {
    day: '2-digit', month: '2-digit', year: 'numeric', timeZone: cfg.timeZone,
  }).format(d)
}

/** 14:05 (24 h no padrão Brasil) */
export function formatTimeWith(value: DateInput, cfg: FormatConfig): string {
  const d = toDate(value)
  if (!d) return ''
  return new Intl.DateTimeFormat(cfg.locale, {
    hour: '2-digit', minute: '2-digit', hourCycle: cfg.locale === 'pt-BR' ? 'h23' : undefined, timeZone: cfg.timeZone,
  }).format(d)
}

/** 04/12/2026 14:05 */
export function formatDateTimeWith(value: DateInput, cfg: FormatConfig): string {
  const d = toDate(value)
  if (!d) return ''
  return `${formatDateWith(d, cfg)} ${formatTimeWith(d, cfg)}`
}

/** Chave yyyy-mm-dd do dia no fuso configurado (para comparar "hoje" e "ontem"). */
function dayKey(d: Date, cfg: FormatConfig): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    year: 'numeric', month: '2-digit', day: '2-digit', timeZone: cfg.timeZone,
  }).format(d)
  return parts
}

/**
 * Dia relativo: "Hoje", "Ontem", dia da semana nos últimos 6 dias ("segunda-feira"), senão dd/mm/aaaa.
 * Em inglês: Today, Yesterday, Monday...
 */
export function formatRelativeDayWith(value: DateInput, cfg: FormatConfig, now: Date = new Date()): string {
  const d = toDate(value)
  if (!d) return ''
  const pt = cfg.locale === 'pt-BR'
  const today = dayKey(now, cfg)
  const target = dayKey(d, cfg)
  if (target === today) return pt ? 'Hoje' : 'Today'
  const diffDays = Math.round((Date.parse(today) - Date.parse(target)) / 86_400_000)
  if (diffDays === 1) return pt ? 'Ontem' : 'Yesterday'
  if (diffDays > 1 && diffDays < 7) {
    return new Intl.DateTimeFormat(cfg.locale, { weekday: 'long', timeZone: cfg.timeZone }).format(d)
  }
  return formatDateWith(d, cfg)
}

/** Hora se for hoje, "Ontem", dia da semana ou data: o formato de lista de conversas. */
export function formatListTimestampWith(value: DateInput, cfg: FormatConfig, now: Date = new Date()): string {
  const d = toDate(value)
  if (!d) return ''
  if (dayKey(d, cfg) === dayKey(now, cfg)) return formatTimeWith(d, cfg)
  return formatRelativeDayWith(d, cfg, now)
}

// ---------- Números ----------

/** 1.234,5 */
export function formatNumberWith(value: number, cfg: FormatConfig, maxDecimals = 2): string {
  return new Intl.NumberFormat(cfg.locale, { maximumFractionDigits: maxDecimals }).format(Number(value) || 0)
}

/** 12,5% — recebe o percentual já multiplicado (12.5, não 0.125). */
export function formatPercentWith(value: number, cfg: FormatConfig, maxDecimals = 1): string {
  return new Intl.NumberFormat(cfg.locale, { style: 'percent', maximumFractionDigits: maxDecimals }).format(
    (Number(value) || 0) / 100,
  )
}

/** R$ 1.490,00 */
export function formatMoneyWith(value: number, currency: string, cfg: FormatConfig): string {
  const code = (currency || 'BRL').trim()
  const amount = Number(value) || 0
  try {
    return new Intl.NumberFormat(cfg.locale, {
      style: 'currency', currency: code,
      minimumFractionDigits: cfg.currencyDecimals, maximumFractionDigits: cfg.currencyDecimals,
    }).format(amount)
  } catch {
    return `${code} ${formatNumberWith(amount, cfg, cfg.currencyDecimals)}`
  }
}

/**
 * Lê um valor digitado. Aceita "1.490,00", "1490,5", "1490.50", "R$ 1.490" e "1,490.00".
 * Regra: o último separador (vírgula ou ponto) seguido de 1 ou 2 dígitos é o decimal; os outros são milhar.
 * Devolve null quando não há número.
 */
export function parseDecimal(input: string | number | null | undefined): number | null {
  if (input === null || input === undefined) return null
  if (typeof input === 'number') return Number.isFinite(input) ? input : null
  const raw = input.replace(/[^\d.,-]/g, '')
  if (!/\d/.test(raw)) return null
  const negative = raw.startsWith('-')
  const body = raw.replace(/-/g, '')
  const m = body.match(/^(.*)[.,](\d{1,2})$/)
  let intPart: string
  let decPart = ''
  if (m) {
    intPart = m[1]
    decPart = m[2]
  } else {
    intPart = body
  }
  intPart = intPart.replace(/[.,]/g, '')
  const n = Number(`${intPart || '0'}${decPart ? `.${decPart}` : ''}`)
  if (!Number.isFinite(n)) return null
  return negative ? -n : n
}

// ---------- Telefone ----------

/**
 * Telefone brasileiro para leitura: +55 (81) 9 9999-9999 (celular com nono dígito),
 * +55 (81) 9999-9999 (fixo ou celular antigo, sem o nono). Outros países: +<dígitos>.
 * Aceita com ou sem +55 e com ou sem máscara.
 */
export function formatPhoneBR(phone: string | null | undefined): string {
  if (!phone) return ''
  let d = phone.replace(/\D/g, '')
  if (!d) return phone
  // Sem "+" e com 10 dígitos (DDD + fixo) ou 11 com 9 depois do DDD (celular): número brasileiro sem o 55.
  const hasPlus = phone.trim().startsWith('+')
  if (!hasPlus && (d.length === 10 || (d.length === 11 && d[2] === '9'))) d = `55${d}`
  if (!d.startsWith('55') || (d.length !== 12 && d.length !== 13)) return `+${d}`
  const ddd = d.slice(2, 4)
  const local = d.slice(4)
  if (local.length === 9) return `+55 (${ddd}) ${local[0]} ${local.slice(1, 5)}-${local.slice(5)}`
  return `+55 (${ddd}) ${local.slice(0, 4)}-${local.slice(4)}`
}

/** Na Velar, telefone no padrão brasileiro; no Deileads, o texto como está gravado. */
export function formatPhone(phone: string | null | undefined): string {
  return IS_VELAR ? formatPhoneBR(phone) : phone ?? ''
}

// ---------- Documentos ----------

/** 000.000.000-00 */
export function formatCPF(value: string | null | undefined): string {
  const d = (value ?? '').replace(/\D/g, '').slice(0, 11)
  if (d.length !== 11) return value ?? ''
  return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`
}

/** 55000-000 */
export function formatCEP(value: string | null | undefined): string {
  const d = (value ?? '').replace(/\D/g, '').slice(0, 8)
  if (d.length !== 8) return value ?? ''
  return `${d.slice(0, 5)}-${d.slice(5)}`
}

// ---------- Atalhos com a configuração da instalação ----------

export const formatDate = (v: DateInput) => formatDateWith(v, FORMAT_CONFIG)
export const formatTime = (v: DateInput) => formatTimeWith(v, FORMAT_CONFIG)
export const formatDateTime = (v: DateInput) => formatDateTimeWith(v, FORMAT_CONFIG)
export const formatRelativeDay = (v: DateInput) => formatRelativeDayWith(v, FORMAT_CONFIG)
export const formatListTimestamp = (v: DateInput) => formatListTimestampWith(v, FORMAT_CONFIG)
export const formatNumber = (v: number, maxDecimals?: number) => formatNumberWith(v, FORMAT_CONFIG, maxDecimals)
export const formatPercent = (v: number, maxDecimals?: number) => formatPercentWith(v, FORMAT_CONFIG, maxDecimals)

/** Dia e mês curtos para eixo de gráfico: 04/12 no padrão Brasil. */
export function formatShortDay(value: DateInput): string {
  const d = toDate(value)
  if (!d) return ''
  return new Intl.DateTimeFormat(APP_LOCALE, {
    day: '2-digit', month: IS_VELAR ? '2-digit' : 'short', timeZone: APP_TIME_ZONE,
  }).format(d)
}

/** Dia da semana curto: "seg." no padrão Brasil. */
export function formatWeekdayShort(value: DateInput): string {
  const d = toDate(value)
  if (!d) return ''
  return new Intl.DateTimeFormat(APP_LOCALE, { weekday: 'short', timeZone: APP_TIME_ZONE }).format(d)
}
