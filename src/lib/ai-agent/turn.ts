// Um "turno" da IA, em funções puras: o que acontece antes de chamar a IA (bloqueios), depois da resposta
// (qualificação + mudança de etapa) e qual follow-up fica agendado. O simulador e o motor usam as mesmas funções,
// então o que a equipe vê no simulador é o que o motor faria. Testado em turn.test.ts.
import { cadenceLimit, cadenceSteps, type AgentConfig, type StageEvent } from './config'
import {
  decideStageMove,
  humanStageReason,
  lineStatus,
  matchesHandoffKeyword,
  matchesOptOut,
  mergeAnswers,
  pickCadence,
  qualificationEvents,
  renderFollowupText,
  scoreLead,
  stepDueAt,
  type LeadAnswers,
  type ScoreResult,
} from './automation'
import { WINDOW_MS, normalizeScale, scaled } from './rules'

export type Gate =
  | { kind: 'opt_out'; message: string }
  | { kind: 'human_stage'; message: string }
  | { kind: 'handoff_keyword'; message: string; keyword: string }
  | { kind: 'line_off'; message: string }
  | { kind: 'out_of_hours'; message: string; reply: string | null }

/**
 * Bloqueios antes da IA, nesta ordem: parar/sair → etapa da equipe → palavra de passagem → linha desligada → fora
 * do horário.
 */
export function gateInbound(
  cfg: AgentConfig,
  line: string | null,
  text: string | null,
  now: Date,
  opts: { scale?: number; stage?: string | null; pipeline?: string | null } = {},
): Gate | null {
  if (matchesOptOut(text, cfg.limits.optout_keywords)) {
    return { kind: 'opt_out', message: 'A paciente pediu para não receber mais mensagens. A IA para e nenhum follow-up é enviado.' }
  }
  const human = humanStageReason(cfg, { stage: opts.stage ?? null, pipeline: opts.pipeline ?? null })
  if (human) return { kind: 'human_stage', message: `A IA não responde: ${human}.` }
  const kw = matchesHandoffKeyword(text, cfg.limits.handoff_keywords)
  if (kw) return { kind: 'handoff_keyword', keyword: kw, message: `A mensagem tem "${kw}": a conversa passa para uma pessoa da equipe, sem resposta da IA.` }
  const st = lineStatus(cfg, line, now)
  if (st.mode === 'off') return { kind: 'line_off', message: 'Esta linha está desligada: a IA não responde, a recepção atende.' }
  // Na demonstração com tempo acelerado o horário não vale (mesma regra do follow-up).
  if (normalizeScale(opts.scale ?? 1) >= 1 && !st.inHours) {
    const reply = cfg.out_of_hours_message.trim() || null
    return { kind: 'out_of_hours', reply, message: reply ? 'Fora do horário: a IA manda só a mensagem de fora do horário.' : 'Fora do horário: a IA não responde.' }
  }
  return null
}

export interface StageStep {
  event: StageEvent
  moved: boolean
  to?: string
  reason: string
  task?: string
  loss_reason?: string
  rule_id?: string
}

export interface AfterReplyPlan {
  answers: LeadAnswers
  score: ScoreResult
  scoreBefore: ScoreResult | null
  /** Etapa ao final (igual à inicial se nada mudou). */
  stage: string | null
  steps: StageStep[]
}

/**
 * Depois da resposta da IA: junta o que a paciente disse, recalcula a pontuação e aplica as regras de etapa em
 * sequência (primeira resposta → qualificado → preferência de agenda / desqualificado). Uma pessoa já ter mexido no
 * lead bloqueia todas as mudanças.
 */
export function planAfterReply(
  cfg: AgentConfig,
  p: {
    stage: string | null
    stagesInPipeline: string[]
    movedByHuman: boolean
    answersBefore: LeadAnswers
    updates: LeadAnswers
    /** É a primeira resposta da IA nesta conversa. */
    firstReply: boolean
    /** A IA passou para humano nesta resposta (não muda etapa por qualificação incompleta). */
    handoff?: boolean
  },
): AfterReplyPlan {
  const answers = mergeAnswers(p.answersBefore, p.updates)
  const hadAnswers = Object.keys(p.answersBefore ?? {}).length > 0
  const scoreBefore = hadAnswers ? scoreLead(p.answersBefore, cfg.qualification) : null
  const score = scoreLead(answers, cfg.qualification)
  const events: StageEvent[] = []
  if (p.firstReply) events.push('primeira_resposta')
  events.push(...qualificationEvents(scoreBefore, score, p.answersBefore ?? {}, answers))

  let stage = p.stage
  const steps: StageStep[] = []
  for (const event of events) {
    const d = decideStageMove(event, { currentStage: stage, stagesInPipeline: p.stagesInPipeline, movedByHuman: p.movedByHuman, klass: score.klass }, cfg)
    if (d.move) {
      steps.push({ event, moved: true, to: d.to, reason: d.reason, task: d.rule.create_task || undefined, loss_reason: d.rule.loss_reason || undefined, rule_id: d.rule.id })
      stage = d.to
    } else {
      steps.push({ event, moved: false, reason: d.reason })
    }
  }
  return { answers, score, scoreBefore, stage, steps }
}

export interface FollowupPlan {
  cadenceId: string
  cadence: string
  step: number
  dueAt: Date
  kind: 'free_text' | 'template'
  text: string | null
  template: string | null
  note: string
  /** Dias desde a última mensagem nossa até este passo. */
  day: number
  /** Ao enviar, aplica a regra "parou de responder" (primeira mensagem de uma fase marcada). */
  marksStopped: boolean
}

/**
 * Próximo follow-up a agendar depois de uma mensagem nossa (stepIndex = 0) ou de um passo enviado.
 * null se nenhuma cadência serve, a cadência acabou ou o limite por lead foi atingido.
 */
export function planNextFollowup(
  cfg: AgentConfig,
  p: {
    stage: string | null
    klass: ScoreResult['klass'] | null
    /** Quando foi a última mensagem nossa / o passo anterior. */
    from: Date
    /** Última mensagem da paciente (para prever a janela de 24 h). */
    lastCustomerAt: Date | null
    /** Passo a agendar, começando em 1. */
    step: number
    stepsSentToLead: number
    scale: number
    approvedTemplates: Set<string>
    vars: Record<string, string | null | undefined>
    /** Cadência já em uso (passos seguintes ficam na mesma). */
    cadenceId?: string | null
  },
): FollowupPlan | null {
  const cadence = (p.cadenceId && cfg.followup.cadences.find((c) => c.id === p.cadenceId && c.enabled)) || pickCadence(cfg, p.stage, p.klass ?? null)
  if (!cadence) return null
  if (p.stepsSentToLead >= cadenceLimit(cadence, cfg.followup)) return null
  const s = cadenceSteps(cadence)[p.step - 1]
  if (!s) return null
  const marksStopped = !!s.enters_phase && !!cadence.phases?.[s.phase]?.marks_stopped
  const extra = { day: s.day, marksStopped }
  const dueAt = stepDueAt({ from: p.from, step: s, hours: cfg.hours, scale: p.scale })
  const inWindow = !!p.lastCustomerAt && dueAt.getTime() - p.lastCustomerAt.getTime() < scaled(WINDOW_MS, p.scale)
  const text = renderFollowupText(s.text, p.vars) || null
  if (inWindow && text) {
    return { cadenceId: cadence.id, cadence: cadence.name, step: p.step, dueAt, kind: 'free_text', text, template: null, note: 'Dentro da janela de 24 h: vai como mensagem normal.', ...extra }
  }
  const approved = !!s.template && p.approvedTemplates.has(s.template)
  return {
    ...extra,
    cadenceId: cadence.id,
    cadence: cadence.name,
    step: p.step,
    dueAt,
    kind: 'template',
    text: null,
    template: s.template || null,
    note: approved
      ? `Fora da janela de 24 h: vai o modelo aprovado ${s.template}.`
      : s.template
        ? `Fora da janela de 24 h e o modelo ${s.template} ainda não está aprovado pela Meta: o passo fica parado até aprovar.`
        : 'Fora da janela de 24 h e o passo não tem modelo: fica parado.',
  }
}
