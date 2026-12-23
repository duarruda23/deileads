import { describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG, normalizeConfig, validateConfig, type AgentConfig } from './config'
import {
  decideFollowup,
  decideStageMove,
  matchesHandoffKeyword,
  matchesOptOut,
  mergeAnswers,
  pickCadence,
  qualificationEvents,
  renderFollowupText,
  scoreLead,
  stepDueAt,
} from './automation'

const cfg: AgentConfig = normalizeConfig(DEFAULT_CONFIG)
/** Cadências por passos de antes de 22/12 (quente, padrão, frio) ligadas e sem o reengajamento. */
const cfgSteps: AgentConfig = normalizeConfig({
  ...cfg,
  followup: { ...cfg.followup, cadences: cfg.followup.cadences.filter((c) => c.id !== 'c-reengajamento').map((c) => ({ ...c, enabled: true })) },
})
const STAGES = ['Lead novo', 'Em atendimento (IA)', 'Qualificado', 'Agendamento proposto', 'Agendado', 'Compareceu', 'Orçamento', 'Fechou', 'Perdido']

describe('pontuação da qualificação', () => {
  it('soma os pontos e classifica como quente', () => {
    const r = scoreLead({ procedimento: 'botox', cidade: 'Caruaru', prazo: 'esta_semana', investimento: 'sei que é 1000' }, cfg.qualification)
    expect(r.score).toBe(3 + 2 + 2)
    expect(r.klass).toBe('quente')
    expect(r.complete).toBe(true)
  })

  it('morno e frio pelos limites das faixas', () => {
    expect(scoreLead({ cidade: 'Gravatá', prazo: 'sem_pressa', procedimento: 'lábios', ja_fez: true }, cfg.qualification).klass).toBe('morno')
    expect(scoreLead({ cidade: 'Recife', prazo: 'sem_pressa', procedimento: 'lábios' }, cfg.qualification).klass).toBe('frio')
  })

  it('cidade sem acento e com bairro também conta', () => {
    expect(scoreLead({ cidade: 'gravata, centro' }, cfg.qualification).matched.map((m) => m.label)).toContain('Cidade atendida')
  })

  it('desqualificado vence qualquer pontuação', () => {
    const r = scoreLead({ prazo: 'esta_semana', cidade: 'Caruaru', desqualificado: 'Menor de idade' }, cfg.qualification)
    expect(r.klass).toBe('desqualificado')
    expect(r.disqualifiedReason).toBe('Menor de idade')
  })

  it('lista o que falta para completar', () => {
    const r = scoreLead({ procedimento: 'botox' }, cfg.qualification)
    expect(r.complete).toBe(false)
    expect(r.missing).toEqual(['cidade', 'prazo'])
  })

  it('limites editáveis mudam a faixa', () => {
    const c = normalizeConfig({ ...cfg, qualification: { ...cfg.qualification, thresholds: { quente: 10, morno: 2 } } })
    expect(scoreLead({ cidade: 'Caruaru', prazo: 'esta_semana', investimento: 'x' }, c.qualification).klass).toBe('morno')
  })

  it('juntar respostas não apaga o que já foi dito', () => {
    expect(mergeAnswers({ cidade: 'Caruaru', prazo: 'este_mes' }, { prazo: 'esta_semana', cidade: '' })).toEqual({ cidade: 'Caruaru', prazo: 'esta_semana' })
  })
})

describe('acontecimentos de etapa vindos da qualificação', () => {
  it('qualificação completa e preferência de agenda', () => {
    const a0 = { procedimento: 'botox' }
    const a1 = { procedimento: 'botox', cidade: 'Caruaru', prazo: 'esta_semana', preferencia_agenda: 'terça à tarde' }
    const ev = qualificationEvents(scoreLead(a0, cfg.qualification), scoreLead(a1, cfg.qualification), a0, a1)
    expect(ev).toEqual(['qualificado', 'preferencia_agenda'])
  })
  it('desqualificação', () => {
    const a1 = { desqualificado: 'Fora da área de atendimento' }
    expect(qualificationEvents(null, scoreLead(a1, cfg.qualification), {}, a1)).toEqual(['desqualificado'])
  })
})

describe('mudança automática de etapa', () => {
  const base = { stagesInPipeline: STAGES, movedByHuman: false, klass: null as null }

  it('primeira resposta: Lead novo → Em atendimento (IA)', () => {
    const d = decideStageMove('primeira_resposta', { ...base, currentStage: 'Lead novo' }, cfg)
    expect(d).toMatchObject({ move: true, to: 'Em atendimento (IA)' })
  })

  it('qualificado só com quente ou morno', () => {
    expect(decideStageMove('qualificado', { ...base, currentStage: 'Em atendimento (IA)', klass: 'morno' }, cfg)).toMatchObject({ move: true, to: 'Qualificado' })
    expect(decideStageMove('qualificado', { ...base, currentStage: 'Em atendimento (IA)', klass: 'frio' }, cfg).move).toBe(false)
  })

  it('preferência de agenda leva a Agendamento proposto com tarefa', () => {
    const d = decideStageMove('preferencia_agenda', { ...base, currentStage: 'Qualificado' }, cfg)
    expect(d.move).toBe(true)
    if (d.move) expect(d.rule.create_task).toContain('Clinicorp')
  })

  it('desqualificado e pedido de saída levam a Perdido; sem resposta vai para "Teve interesse, mas não agora"', () => {
    const stages = [...STAGES.slice(0, -1), 'Teve interesse, mas não agora', 'Perdido']
    expect(decideStageMove('desqualificado', { ...base, currentStage: 'Qualificado' }, cfg)).toMatchObject({ move: true, to: 'Perdido' })
    const saiu = decideStageMove('pediu_para_sair', { ...base, stagesInPipeline: stages, currentStage: 'Qualificado' }, cfg)
    expect(saiu).toMatchObject({ move: true, to: 'Perdido' })
    expect(saiu.move && saiu.rule.loss_reason).toBe('Pediu para não receber mensagens')
    const parou = decideStageMove('parou_de_responder', { ...base, stagesInPipeline: stages, currentStage: 'Em atendimento (IA)' }, cfg)
    expect(parou).toMatchObject({ move: true, to: 'Teve interesse, mas não agora' })
    const fim = decideStageMove('followup_encerrado', { ...base, stagesInPipeline: stages, currentStage: 'Em atendimento (IA)' }, cfg)
    expect(fim).toMatchObject({ move: true, to: 'Teve interesse, mas não agora' })
    expect(fim.move && fim.rule.loss_reason).toBeFalsy()
  })

  it('sem a etapa nova no funil, "parou de responder" não move ninguém', () => {
    expect(decideStageMove('parou_de_responder', { ...base, currentStage: 'Em atendimento (IA)' }, cfg).move).toBe(false)
  })

  it('nunca move para etapa da recepção, mesmo configurada', () => {
    const c = normalizeConfig({ ...cfg, stage_rules: [{ id: 'x', event: 'preferencia_agenda', enabled: true, to_stage: 'Agendado', from_stages: [] }] })
    expect(decideStageMove('preferencia_agenda', { ...base, currentStage: 'Qualificado' }, c).move).toBe(false)
    for (const s of ['Agendado', 'Compareceu', 'Orçamento', 'Fechou']) {
      const c2 = normalizeConfig({ ...cfg, protected_stages: [], stage_rules: [{ id: 'y', event: 'qualificado', enabled: true, to_stage: s, from_stages: [] }] })
      expect(decideStageMove('qualificado', { ...base, currentStage: 'Lead novo', klass: 'quente' }, c2).move).toBe(false)
    }
  })

  it('não tira lead de etapa da recepção (ex.: desqualificar quem já está Agendado)', () => {
    expect(decideStageMove('desqualificado', { ...base, currentStage: 'Agendado' }, cfg).move).toBe(false)
    expect(decideStageMove('followup_encerrado', { ...base, currentStage: 'Orçamento' }, cfg).move).toBe(false)
  })

  it('não mexe em lead que uma pessoa já moveu', () => {
    const d = decideStageMove('qualificado', { ...base, currentStage: 'Em atendimento (IA)', klass: 'quente', movedByHuman: true }, cfg)
    expect(d.move).toBe(false)
  })

  it('não move para etapa que não existe no funil nem para a mesma etapa', () => {
    expect(decideStageMove('primeira_resposta', { ...base, currentStage: 'Lead novo', stagesInPipeline: ['Lead novo'] }, cfg).move).toBe(false)
    expect(decideStageMove('qualificado', { ...base, currentStage: 'Qualificado', klass: 'quente' }, cfg).move).toBe(false)
  })

  it('respeita a etapa de origem da regra', () => {
    expect(decideStageMove('primeira_resposta', { ...base, currentStage: 'Qualificado' }, cfg).move).toBe(false)
  })
})

describe('follow-up', () => {
  const step = { after_hours: 2, text: 'Oi, {{nome}}! Dúvida sobre {{procedimento}}?', template: 'velar_retomada_1' }
  const hours = cfg.hours
  const base = {
    optedOut: false,
    humanHandles: false,
    customerRepliedSinceScheduled: false,
    stageChangedSinceScheduled: false,
    stepsSentToLead: 0,
    maxStepsPerLead: 5,
    hours,
    scale: 1,
    step,
    approvedTemplates: new Set<string>(),
    vars: { nome: 'Ana', procedimento: 'botox' },
  }
  // Quinta 04/12/2026 10:00 em Recife = 13:00 UTC
  const now = new Date('2026-12-04T13:00:00Z')

  it('padrão desde 22/12: reengajamento para todo mundo', () => {
    for (const k of ['quente', 'morno', 'frio', null] as const) expect(pickCadence(cfg, 'Em atendimento (IA)', k)?.id).toBe('c-reengajamento')
  })

  it('cadência por classificação: quente tem a sua, frio a sua, resto a padrão', () => {
    const cfg = cfgSteps
    expect(pickCadence(cfg, 'Em atendimento (IA)', 'quente')?.id).toBe('c-quente')
    expect(pickCadence(cfg, 'Em atendimento (IA)', 'frio')?.id).toBe('c-padrao')
    expect(pickCadence(cfg, 'Em atendimento (IA)', null)?.id).toBe('c-padrao')
  })

  it('a primeira cadência que casa vence (ordem editável)', () => {
    const cfg = cfgSteps
    const c = normalizeConfig({ ...cfg, followup: { ...cfg.followup, cadences: [cfg.followup.cadences[2], cfg.followup.cadences[1]] } })
    expect(pickCadence(c, null, 'frio')?.id).toBe('c-frio')
  })

  it('dentro da janela: texto livre com variáveis', () => {
    const d = decideFollowup({ ...base, now, lastCustomerMessageAt: new Date(now.getTime() - 3 * 3600e3) })
    expect(d).toEqual({ action: 'send', send: { kind: 'free_text' }, text: 'Oi, Ana! Dúvida sobre botox?' })
  })

  it('fora da janela sem modelo aprovado: fica parado com o motivo', () => {
    const d = decideFollowup({ ...base, now, lastCustomerMessageAt: new Date(now.getTime() - 30 * 3600e3) })
    expect(d.action).toBe('wait')
    if (d.action === 'wait') expect(d.reason).toContain('velar_retomada_1')
  })

  it('fora da janela com modelo aprovado: envia o modelo', () => {
    const d = decideFollowup({ ...base, now, lastCustomerMessageAt: new Date(now.getTime() - 30 * 3600e3), approvedTemplates: new Set(['velar_retomada_1']) })
    expect(d).toEqual({ action: 'send', send: { kind: 'template', template: 'velar_retomada_1' } })
  })

  it('para quando responde, quando humano assume, quando muda de etapa, quando pede para sair', () => {
    const last = new Date(now.getTime() - 3600e3)
    expect(decideFollowup({ ...base, now, lastCustomerMessageAt: last, customerRepliedSinceScheduled: true }).action).toBe('cancel')
    expect(decideFollowup({ ...base, now, lastCustomerMessageAt: last, humanHandles: true }).action).toBe('skip')
    expect(decideFollowup({ ...base, now, lastCustomerMessageAt: last, stageChangedSinceScheduled: true }).action).toBe('skip')
    expect(decideFollowup({ ...base, now, lastCustomerMessageAt: last, optedOut: true }).action).toBe('skip')
  })

  it('respeita o limite de passos por lead', () => {
    const d = decideFollowup({ ...base, now, lastCustomerMessageAt: new Date(now.getTime() - 3600e3), stepsSentToLead: 5 })
    expect(d).toMatchObject({ action: 'skip' })
  })

  it('fora do horário comercial espera o próximo horário', () => {
    const night = new Date('2026-12-04T23:30:00Z') // 20:30 em Recife
    const d = decideFollowup({ ...base, now: night, lastCustomerMessageAt: new Date(night.getTime() - 3600e3) })
    expect(d.action).toBe('wait')
    if (d.action === 'wait') expect(d.retryAt?.toISOString()).toBe('2026-12-05T11:00:00.000Z') // sábado 08:00
  })

  it('vencimento empurrado para o horário comercial', () => {
    const from = new Date('2026-12-04T21:30:00Z') // 18:30 em Recife
    expect(stepDueAt({ from, step, hours, scale: 1 }).toISOString()).toBe('2026-12-05T11:00:00.000Z')
  })

  it('variáveis vazias não deixam texto quebrado', () => {
    expect(renderFollowupText('Oi, {{nome}}! Sobre {{procedimento}}.', {})).toBe('Oi! Sobre o procedimento.')
  })
})

describe('regras e limites', () => {
  it('palavras de passagem para humano', () => {
    expect(matchesHandoffKeyword('tive uma reação depois do procedimento', cfg.limits.handoff_keywords)).toBe('reação')
    expect(matchesHandoffKeyword('quero marcar', cfg.limits.handoff_keywords)).toBeNull()
    expect(matchesHandoffKeyword('isso dói? sem dor?', ['dor'])).toBe('dor')
    expect(matchesHandoffKeyword('adorei', ['dor'])).toBeNull()
  })
  it('parar/sair', () => {
    expect(matchesOptOut('Parar', cfg.limits.optout_keywords)).toBe(true)
    expect(matchesOptOut('sair da lista!', cfg.limits.optout_keywords)).toBe(true)
    expect(matchesOptOut('não quero parar de cuidar da pele', cfg.limits.optout_keywords)).toBe(false)
  })
})

describe('configuração', () => {
  it('normaliza lixo para o padrão', () => {
    expect(normalizeConfig(null).lines.length).toBe(2)
    expect(normalizeConfig({ lines: 'x' }).lines.length).toBe(2)
  })
  it('etapas da recepção ficam sempre protegidas', () => {
    expect(normalizeConfig({ protected_stages: [] }).protected_stages).toEqual(expect.arrayContaining(['Agendado', 'Compareceu', 'Orçamento', 'Fechou']))
  })
  it('validação aponta etapa inexistente e passo vazio', () => {
    const c = normalizeConfig({ ...cfg, stage_rules: [{ id: 'a', event: 'qualificado', enabled: true, to_stage: 'Xis', from_stages: [] }], followup: { max_steps_per_lead: 3, cadences: [{ id: 'c', name: 'C', enabled: true, stages: [], classes: [], steps: [{ after_hours: 1, text: '', template: '' }] }] } })
    const issues = validateConfig(c, STAGES)
    expect(issues.some((i) => i.includes('Xis'))).toBe(true)
    expect(issues.some((i) => i.includes('passo 1'))).toBe(true)
  })
})
