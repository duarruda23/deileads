import { describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG, normalizeConfig } from './config'
import { gateInbound, planAfterReply, planNextFollowup } from './turn'

const cfg = normalizeConfig(DEFAULT_CONFIG)
/** Cadências por passos de antes de 22/12 ligadas e sem o reengajamento. */
const cfgSteps = normalizeConfig({
  ...cfg,
  followup: { ...cfg.followup, cadences: cfg.followup.cadences.filter((c) => c.id !== 'c-reengajamento').map((c) => ({ ...c, enabled: true })) },
})
const STAGES = ['Lead novo', 'Em atendimento (IA)', 'Qualificado', 'Agendamento proposto', 'Agendado', 'Compareceu', 'Orçamento', 'Fechou', 'Perdido']
// Quinta 04/12/2026 10:00 em Recife
const now = new Date('2026-12-04T13:00:00Z')

describe('bloqueios antes da IA', () => {
  it('parar/sair vem antes de tudo', () => {
    expect(gateInbound(cfg, 'clinica', 'parar', now)?.kind).toBe('opt_out')
  })
  it('palavra de passagem para humano', () => {
    expect(gateInbound(cfg, 'clinica', 'tive uma reação no lábio', now)).toMatchObject({ kind: 'handoff_keyword', keyword: 'reação' })
  })
  it('linha desligada', () => {
    const c = normalizeConfig({ ...cfg, lines: cfg.lines.map((l) => ({ ...l, mode: 'off' })) })
    expect(gateInbound(c, 'clinica', 'oi', now)?.kind).toBe('line_off')
  })
  it('fora do horário manda só a mensagem de fora do horário; na demonstração acelerada não bloqueia', () => {
    const night = new Date('2026-12-04T23:30:00Z')
    const g = gateInbound(cfg, 'clinica', 'oi', night)
    expect(g?.kind).toBe('out_of_hours')
    expect(g && g.kind === 'out_of_hours' && g.reply).toBeTruthy()
    expect(gateInbound(cfg, 'clinica', 'oi', night, { scale: 1 / 60 })).toBeNull()
  })
  it('mensagem normal em horário passa', () => {
    expect(gateInbound(cfg, 'clinica', 'quanto custa o botox?', now)).toBeNull()
  })
})

describe('depois da resposta: qualificação e etapa em sequência', () => {
  it('primeira resposta leva para Em atendimento (IA)', () => {
    const r = planAfterReply(cfg, { stage: 'Lead novo', stagesInPipeline: STAGES, movedByHuman: false, answersBefore: {}, updates: { procedimento: 'botox' }, firstReply: true })
    expect(r.stage).toBe('Em atendimento (IA)')
    expect(r.answers).toEqual({ procedimento: 'botox' })
  })

  it('qualificação completa e quente avança até Qualificado; com dia e turno, até Agendamento proposto com tarefa', () => {
    const r = planAfterReply(cfg, {
      stage: 'Em atendimento (IA)',
      stagesInPipeline: STAGES,
      movedByHuman: false,
      answersBefore: { procedimento: 'botox' },
      updates: { cidade: 'Caruaru', prazo: 'esta_semana', preferencia_agenda: 'terça de manhã' },
      firstReply: false,
    })
    expect(r.score.klass).toBe('morno')
    expect(r.steps.filter((s) => s.moved).map((s) => s.to)).toEqual(['Qualificado', 'Agendamento proposto'])
    expect(r.stage).toBe('Agendamento proposto')
    expect(r.steps.find((s) => s.to === 'Agendamento proposto')?.task).toBeTruthy()
  })

  it('lead que uma pessoa moveu não sai do lugar, mas a pontuação é gravada', () => {
    const r = planAfterReply(cfg, { stage: 'Lead novo', stagesInPipeline: STAGES, movedByHuman: true, answersBefore: {}, updates: { procedimento: 'botox', cidade: 'Caruaru', prazo: 'esta_semana' }, firstReply: true })
    expect(r.stage).toBe('Lead novo')
    expect(r.steps.every((s) => !s.moved)).toBe(true)
    expect(r.score.score).toBeGreaterThan(0)
  })

  it('desqualificado vai para Perdido com o motivo', () => {
    const r = planAfterReply(cfg, { stage: 'Em atendimento (IA)', stagesInPipeline: STAGES, movedByHuman: false, answersBefore: {}, updates: { desqualificado: 'Menor de idade' }, firstReply: false })
    expect(r.stage).toBe('Perdido')
    expect(r.score.klass).toBe('desqualificado')
  })

  it('lead já Agendado nunca é tirado de lá pela IA', () => {
    const r = planAfterReply(cfg, { stage: 'Agendado', stagesInPipeline: STAGES, movedByHuman: false, answersBefore: {}, updates: { desqualificado: 'Fora da área de atendimento' }, firstReply: false })
    expect(r.stage).toBe('Agendado')
  })
})

describe('próximo follow-up (cadências por passos)', () => {
  const cfg = cfgSteps
  const base = { stage: 'Em atendimento (IA)', klass: null, lastCustomerAt: now, stepsSentToLead: 0, scale: 1, approvedTemplates: new Set<string>(), vars: { nome: 'Ana', procedimento: 'botox' } }

  it('passo 1 da cadência padrão: texto livre dentro da janela', () => {
    const f = planNextFollowup(cfg, { ...base, from: now, step: 1 })
    expect(f).toMatchObject({ cadenceId: 'c-padrao', kind: 'free_text', text: 'Oi, Ana! Ficou com alguma dúvida sobre botox? Posso te ajudar.' })
    expect(f?.dueAt.toISOString()).toBe('2026-12-04T15:00:00.000Z')
  })

  it('passo de modelo sem aprovação: avisa que fica parado', () => {
    const f = planNextFollowup(cfg, { ...base, from: now, step: 3 })
    expect(f?.kind).toBe('template')
    expect(f?.note).toContain('não está aprovado')
  })

  it('quente usa a cadência mais curta', () => {
    expect(planNextFollowup(cfg, { ...base, klass: 'quente', from: now, step: 1 })?.cadenceId).toBe('c-quente')
  })

  it('fim da cadência ou limite por lead: nada a agendar', () => {
    expect(planNextFollowup(cfg, { ...base, from: now, step: 99 })).toBeNull()
    expect(planNextFollowup(cfg, { ...base, from: now, step: 1, stepsSentToLead: cfg.followup.max_steps_per_lead })).toBeNull()
  })

  it('passos seguintes ficam na mesma cadência mesmo que a classificação mude', () => {
    expect(planNextFollowup(cfg, { ...base, klass: 'quente', from: now, step: 2, cadenceId: 'c-padrao' })?.cadenceId).toBe('c-padrao')
  })
})
