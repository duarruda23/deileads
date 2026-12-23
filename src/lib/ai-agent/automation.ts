// Regras puras da IA qualificatória: pontuação, mudança de etapa e plano de follow-up.
// Sem banco e sem rede; o motor (engine.ts) busca os dados, chama estas funções e grava o resultado.
// Testes: automation.test.ts.

import {
  ALWAYS_PROTECTED_STAGES,
  cadenceSteps,
  type AgentConfig,
  type Cadence,
  type FollowupStep,
  type LeadClass,
  type Qualification,
  type QualificationField,
  type StageEvent,
  type StageRule,
} from './config'
import { decideSend, isBusinessTime, nextBusinessTime, scaled, HOUR_MS, type SendDecision } from './rules'

const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim()

// ---------- Qualificação ----------

/** Respostas coletadas pela IA (o que está gravado no lead). */
export interface LeadAnswers {
  procedimento?: string | null
  cidade?: string | null
  prazo?: string | null
  ja_fez?: boolean | null
  investimento?: string | null
  preferencia_agenda?: string | null
  /** Motivo de desqualificação marcado pela IA (fora da área, menor de idade...). */
  desqualificado?: string | null
}

export interface ScoreResult {
  score: number
  klass: LeadClass
  /** Regras que somaram pontos, para mostrar na tela e no registro. */
  matched: { label: string; points: number }[]
  /** Perguntas obrigatórias ainda sem resposta. */
  missing: QualificationField[]
  complete: boolean
  disqualifiedReason: string | null
}

function filled(a: LeadAnswers, f: QualificationField): boolean {
  const v = a[f]
  if (typeof v === 'boolean') return true
  return typeof v === 'string' && v.trim().length > 0
}

/** Junta respostas novas às anteriores sem apagar o que a IA não mencionou desta vez. */
export function mergeAnswers(prev: LeadAnswers | null | undefined, next: LeadAnswers | null | undefined): LeadAnswers {
  const out: LeadAnswers = { ...(prev ?? {}) }
  for (const [k, v] of Object.entries(next ?? {}) as [keyof LeadAnswers, LeadAnswers[keyof LeadAnswers]][]) {
    if (v === null || v === undefined) continue
    if (typeof v === 'string' && !v.trim()) continue
    ;(out as Record<string, unknown>)[k] = typeof v === 'string' ? v.trim().slice(0, 300) : v
  }
  return out
}

export function scoreLead(answers: LeadAnswers, q: Qualification): ScoreResult {
  const matched: { label: string; points: number }[] = []
  for (const r of q.rules) {
    let hit = false
    switch (r.condition) {
      case 'prazo_igual':
        hit = !!answers.prazo && fold(answers.prazo) === fold(r.value ?? '')
        break
      case 'cidade_em': {
        const city = answers.cidade ? fold(answers.cidade) : ''
        const list = (r.value ?? '').split(',').map(fold).filter(Boolean)
        hit = !!city && list.some((c) => city === c || city.includes(c))
        break
      }
      case 'ja_fez':
        hit = typeof answers.ja_fez === 'boolean' && answers.ja_fez === (fold(r.value ?? 'sim') === 'sim')
        break
      case 'conhece_valor':
        hit = filled(answers, 'investimento')
        break
      case 'preenchido':
        hit = !!r.field && filled(answers, r.field)
        break
    }
    if (hit && r.points !== 0) matched.push({ label: r.label, points: r.points })
  }
  const score = matched.reduce((s, m) => s + m.points, 0)
  const missing = q.questions.filter((x) => x.required && !filled(answers, x.field)).map((x) => x.field)
  const disqualifiedReason = answers.desqualificado?.trim() || null
  let klass: LeadClass
  if (disqualifiedReason) klass = 'desqualificado'
  else if (score >= q.thresholds.quente) klass = 'quente'
  else if (score >= q.thresholds.morno) klass = 'morno'
  else klass = 'frio'
  return { score, klass, matched, missing, complete: missing.length === 0, disqualifiedReason }
}

// ---------- Mudança de etapa ----------

export interface StageContext {
  /** Etapa atual do lead (nome). */
  currentStage: string | null
  /** Etapas que existem no funil do lead. */
  stagesInPipeline: string[]
  /** Uma pessoa já moveu este lead alguma vez (deal_stage_history com usuário). */
  movedByHuman: boolean
  klass: LeadClass | null
}

export type StageDecision =
  | { move: true; to: string; rule: StageRule; reason: string }
  | { move: false; reason: string }

export function isProtectedStage(stage: string | null | undefined, cfg: Pick<AgentConfig, 'protected_stages'>): boolean {
  if (!stage) return false
  const s = fold(stage)
  return [...ALWAYS_PROTECTED_STAGES, ...cfg.protected_stages].some((p) => fold(p) === s)
}

/**
 * Decide se a IA move o lead por causa de `event`.
 * Nunca move: para etapa protegida (da recepção); lead que está numa etapa protegida; lead que uma pessoa já moveu;
 * para etapa que não existe no funil; para a etapa em que ele já está.
 */
export function decideStageMove(event: StageEvent, ctx: StageContext, cfg: Pick<AgentConfig, 'stage_rules' | 'protected_stages'>): StageDecision {
  if (ctx.movedByHuman) return { move: false, reason: 'uma pessoa já moveu este lead; a IA não mexe mais nele' }
  if (isProtectedStage(ctx.currentStage, cfg)) return { move: false, reason: `o lead está em "${ctx.currentStage}", etapa da recepção` }
  const rules = cfg.stage_rules.filter((r) => r.enabled && r.event === event)
  if (!rules.length) return { move: false, reason: 'nenhuma regra ativa para este acontecimento' }
  for (const rule of rules) {
    if (!rule.to_stage) continue
    if (isProtectedStage(rule.to_stage, cfg)) continue
    if (!ctx.stagesInPipeline.some((s) => fold(s) === fold(rule.to_stage))) continue
    if (ctx.currentStage && fold(ctx.currentStage) === fold(rule.to_stage)) return { move: false, reason: `o lead já está em "${rule.to_stage}"` }
    if (rule.from_stages.length && !rule.from_stages.some((s) => ctx.currentStage && fold(s) === fold(ctx.currentStage))) continue
    if (rule.classes?.length && (!ctx.klass || !rule.classes.includes(ctx.klass))) continue
    return { move: true, to: rule.to_stage, rule, reason: describeEvent(event) }
  }
  return { move: false, reason: 'as regras deste acontecimento não se aplicam à etapa ou à classificação atual' }
}

export function describeEvent(e: StageEvent): string {
  switch (e) {
    case 'primeira_resposta':
      return 'primeira resposta da IA'
    case 'qualificado':
      return 'qualificação completa'
    case 'preferencia_agenda':
      return 'paciente informou dia e turno'
    case 'desqualificado':
      return 'lead desqualificado'
    case 'parou_de_responder':
      return 'parou de responder (início do contato mensal)'
    case 'followup_encerrado':
      return 'follow-up encerrado sem resposta'
    case 'pediu_para_sair':
      return 'paciente pediu para não receber mensagens'
  }
}

// ---------- Etapas da equipe (a IA não atende) ----------

/**
 * A IA não responde nem manda follow-up quando o lead está numa etapa da equipe (ex.: Orçamento, Fechou) ou num
 * funil da equipe (ex.: Base de recorrência). Devolve o motivo, ou null se a IA pode atender.
 */
export function humanStageReason(cfg: Pick<AgentConfig, 'human_stages' | 'human_pipelines'>, p: { stage: string | null; pipeline: string | null }): string | null {
  if (p.pipeline && cfg.human_pipelines.some((x) => fold(x) === fold(p.pipeline!))) return `o lead está no funil "${p.pipeline}", que é da equipe`
  if (p.stage && cfg.human_stages.some((x) => fold(x) === fold(p.stage!))) return `o lead está em "${p.stage}": daqui em diante é a equipe`
  return null
}

// ---------- Linha pela origem ----------

/**
 * Linha da conversa, nesta ordem: origem do lead (campanha, anúncio, formulário ou campo "Linha") → palavras da
 * primeira mensagem → linha padrão. A origem vem antes porque é o que diz de qual perfil a pessoa veio.
 */
export function detectLineFromConfig(
  cfg: Pick<AgentConfig, 'lines' | 'default_line'>,
  p: { origins: (string | null | undefined)[]; text: string | null | undefined },
): { line: string | null; by: 'origem' | 'mensagem' | 'padrao' } {
  const origin = p.origins.filter((o): o is string => !!o && !!o.trim()).map(fold)
  if (origin.length) {
    // Campo "Linha" com o nome exato da linha vence qualquer palavra.
    for (const l of cfg.lines) if (origin.some((o) => o === fold(l.label) || o === fold(l.key))) return { line: l.key, by: 'origem' }
    for (const l of cfg.lines) {
      if (l.origin_keywords.some((k) => fold(k) && origin.some((o) => o.includes(fold(k))))) return { line: l.key, by: 'origem' }
    }
  }
  const t = fold(p.text ?? '')
  if (t) for (const l of cfg.lines) if (l.entry_keywords.some((k) => fold(k) && t.includes(fold(k)))) return { line: l.key, by: 'mensagem' }
  return { line: cfg.default_line || cfg.lines[0]?.key || null, by: 'padrao' }
}

// ---------- Palavras proibidas na resposta ----------

/**
 * Palavras proibidas que aparecem na resposta da IA (as gerais e as da linha). Comparação sem acento e por
 * palavra inteira: "médica" pega "medica" e "Médicas", mas não "medicamento". Resposta com alguma delas nunca
 * sai sozinha: vira rascunho para a recepção.
 */
export function forbiddenInReply(text: string | null | undefined, cfg: Pick<AgentConfig, 'lines' | 'limits'>, line: string | null): string[] {
  const t = fold(text ?? '')
  if (!t) return []
  const l = cfg.lines.find((x) => x.key === line)
  const terms = [...cfg.limits.forbidden_terms, ...(l?.forbidden_terms ?? [])]
  const hits: string[] = []
  for (const term of terms) {
    const k = fold(term)
    if (!k) continue
    const re = new RegExp(`(^|[^a-z0-9])${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}s?([^a-z0-9]|$)`)
    if (re.test(t) && !hits.includes(term)) hits.push(term)
  }
  return hits
}

/** Acontecimentos de etapa gerados por uma atualização de qualificação (antes → depois). */
export function qualificationEvents(before: ScoreResult | null, after: ScoreResult, answersBefore: LeadAnswers, answersAfter: LeadAnswers): StageEvent[] {
  const events: StageEvent[] = []
  if (after.disqualifiedReason && !before?.disqualifiedReason) events.push('desqualificado')
  if (!after.disqualifiedReason) {
    if (after.complete && !before?.complete) events.push('qualificado')
    else if (after.complete && before && before.klass !== after.klass) events.push('qualificado')
    if (answersAfter.preferencia_agenda?.trim() && !answersBefore.preferencia_agenda?.trim()) events.push('preferencia_agenda')
  }
  return events
}

// ---------- Follow-up ----------

/** Primeira cadência ativa que vale para a etapa e a classificação do lead. */
export function pickCadence(cfg: Pick<AgentConfig, 'followup'>, stage: string | null, klass: LeadClass | null): Cadence | null {
  for (const c of cfg.followup.cadences) {
    if (!c.enabled || !cadenceSteps(c).length) continue
    if (c.stages.length && !c.stages.some((s) => stage && fold(s) === fold(stage))) continue
    if (c.classes.length && (!klass || !c.classes.includes(klass))) continue
    return c
  }
  return null
}

/** Troca {{nome}} e {{procedimento}} (e outras chaves dadas) no texto do passo. */
export function renderFollowupText(text: string, vars: Record<string, string | null | undefined>): string {
  return text
    .replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k: string) => {
      const v = vars[k]
      if (v && v.trim()) return v.trim()
      return k === 'nome' ? '' : k === 'procedimento' ? 'o procedimento' : ''
    })
    .replace(/\s+([,!?.])/g, '$1')
    .replace(/,\s*!/g, '!')
    .replace(/\s{2,}/g, ' ')
    .trim()
}

export interface StepPlanInput {
  now: Date
  /** Hora do evento de referência: última mensagem nossa (passo 1) ou passo anterior. */
  from: Date
  step: FollowupStep
  hours: AgentConfig['hours']
  scale: number
}

/** Quando o passo vence: from + after_hours, empurrado para o próximo horário comercial. */
export function stepDueAt(p: Omit<StepPlanInput, 'now'>): Date {
  const raw = new Date(p.from.getTime() + scaled(p.step.after_hours * HOUR_MS, p.scale))
  return nextBusinessTime(raw, p.hours, p.scale)
}

export type FollowupDecision =
  | { action: 'send'; send: Exclude<SendDecision, { kind: 'wait' }>; text?: string }
  | { action: 'wait'; reason: string; retryAt?: Date }
  | { action: 'skip'; reason: string }
  | { action: 'cancel'; reason: string }

/**
 * Decisão final antes de enviar um passo. Ordem dos bloqueios (o primeiro vence):
 * pediu para sair → humano assumiu → paciente respondeu → mudou de etapa → limite de passos → fora do horário →
 * janela de 24 h (texto livre / modelo aprovado / espera com motivo).
 */
export function decideFollowup(p: {
  now: Date
  optedOut: boolean
  humanHandles: boolean
  customerRepliedSinceScheduled: boolean
  stageChangedSinceScheduled: boolean
  stepsSentToLead: number
  maxStepsPerLead: number
  hours: AgentConfig['hours']
  scale: number
  lastCustomerMessageAt: Date | null
  step: FollowupStep
  approvedTemplates: Set<string>
  vars: Record<string, string | null | undefined>
}): FollowupDecision {
  if (p.optedOut) return { action: 'skip', reason: 'paciente pediu para sair' }
  if (p.humanHandles) return { action: 'skip', reason: 'alguém da equipe assumiu a conversa' }
  if (p.customerRepliedSinceScheduled) return { action: 'cancel', reason: 'paciente respondeu' }
  if (p.stageChangedSinceScheduled) return { action: 'skip', reason: 'o lead mudou de etapa' }
  if (p.stepsSentToLead >= p.maxStepsPerLead) return { action: 'skip', reason: `limite de ${p.maxStepsPerLead} follow-ups por lead atingido` }
  if (p.scale >= 1 && !isBusinessTime(p.now, p.hours)) {
    return { action: 'wait', reason: 'fora do horário comercial', retryAt: nextBusinessTime(p.now, p.hours, p.scale) }
  }
  const decision = decideSend({
    now: p.now,
    lastCustomerMessageAt: p.lastCustomerMessageAt,
    scale: p.scale,
    templates: p.step.template ? [p.step.template] : [],
    approvedTemplates: p.approvedTemplates,
  })
  if (decision.kind === 'wait') return { action: 'wait', reason: decision.reason }
  if (decision.kind === 'free_text') {
    const text = renderFollowupText(p.step.text, p.vars)
    if (!text) {
      // Dentro da janela mas o passo só tem modelo: usa o modelo se aprovado.
      if (p.step.template && p.approvedTemplates.has(p.step.template)) return { action: 'send', send: { kind: 'template', template: p.step.template } }
      return { action: 'wait', reason: p.step.template ? `o modelo ${p.step.template} não está aprovado pela Meta` : 'passo sem texto' }
    }
    return { action: 'send', send: decision, text }
  }
  return { action: 'send', send: decision }
}

/** A IA atende agora? Linha desligada ou fora do horário de atendimento da IA. */
export function lineStatus(cfg: Pick<AgentConfig, 'lines' | 'hours'>, line: string | null, now: Date): { mode: 'off' | 'draft' | 'auto'; inHours: boolean } {
  const l = cfg.lines.find((x) => x.key === line) ?? cfg.lines[0]
  return { mode: l?.mode ?? 'off', inHours: isBusinessTime(now, cfg.hours) }
}

/** Palavra que força passagem para humano (configurável na aba Regras e limites). */
export function matchesHandoffKeyword(text: string | null | undefined, keywords: string[]): string | null {
  const t = fold(text ?? '')
  if (!t) return null
  for (const k of keywords) {
    const kk = fold(k)
    if (kk && new RegExp(`(^|[^a-z0-9])${kk.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9]|$)`).test(t)) return k
  }
  return null
}

/** "Parar/sair" configurável: a mensagem inteira é uma das palavras (com variações curtas). */
export function matchesOptOut(text: string | null | undefined, keywords: string[]): boolean {
  const t = fold(text ?? '').replace(/[.!]+$/, '')
  if (!t) return false
  return keywords.some((k) => {
    const kk = fold(k)
    return !!kk && (t === kk || new RegExp(`^${kk}\\s+(da lista|de receber|mensagens?)$`).test(t))
  })
}
