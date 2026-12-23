// Combinados da reunião de 22/12 com o Weverthon (Clínica Velar): etapa "Teve interesse, mas não agora",
// Base de recorrência, cadência de reengajamento, etiquetas de interesse e regra da IA por canal.
import { describe, expect, it } from 'vitest'
import {
  DEFAULT_CONFIG,
  REENGAGE_CADENCE,
  STAGE_NOT_NOW,
  V1_LINE_RULES,
  V1_NEVER_MEDICA,
  cadenceSteps,
  expandPhases,
  normalizeConfig,
  upgradeConfig,
  validateConfig,
} from './config'
import { detectLineFromConfig, forbiddenInReply, humanStageReason } from './automation'
import { gateInbound, planNextFollowup } from './turn'
import { buildConfigPrompt } from './prompt'
import { INTEREST_TAGS, planStructure } from './structure'
import { decideRecurrence } from '../pipelines/recurrence'

const cfg = normalizeConfig(DEFAULT_CONFIG)
const STAGES = ['Lead novo', 'Em atendimento (IA)', 'Qualificado', 'Agendamento proposto', 'Agendado', 'Compareceu', 'Orçamento', 'Fechou', STAGE_NOT_NOW, 'Perdido']
const now = new Date('2026-12-04T13:00:00Z') // quinta, 10h em Recife

describe('cadência de reengajamento', () => {
  const days = cadenceSteps(REENGAGE_CADENCE).map((s) => s.day)

  it('1 por dia por 7 dias, depois a cada 3 dias até 1 mês, depois 1 por mês', () => {
    expect(days.slice(0, 7)).toEqual([1, 2, 3, 4, 5, 6, 7])
    expect(days.slice(7, 14)).toEqual([10, 13, 16, 19, 22, 25, 28])
    expect(days.slice(14, 17)).toEqual([30, 60, 90])
  })

  it('para no limite de mensagens da cadência', () => {
    expect(days).toHaveLength(REENGAGE_CADENCE.max_messages!)
    expect(expandPhases(REENGAGE_CADENCE.phases!, 5)).toHaveLength(5)
  })

  it('a primeira mensagem mensal marca "parou de responder"; as outras não', () => {
    const steps = cadenceSteps(REENGAGE_CADENCE)
    const marks = steps.map((s, i) => (s.enters_phase && REENGAGE_CADENCE.phases![s.phase].marks_stopped ? i : -1)).filter((i) => i >= 0)
    expect(marks).toEqual([14])
    expect(steps[14].day).toBe(30)
  })

  it('mensagens da fase se revezam e cada fase usa o seu modelo', () => {
    const steps = cadenceSteps(REENGAGE_CADENCE)
    expect(steps[0].text).not.toBe(steps[1].text)
    expect(steps[0].text).toBe(steps[2].text)
    expect(steps[0].template).toBe('velar_retomada_1')
    expect(steps[7].template).toBe('velar_retomada_2')
    expect(steps[14].template).toBe('velar_retomada_mensal')
  })

  it('fase sem fim no meio e intervalo minúsculo não travam', () => {
    expect(expandPhases([{ every_days: 0, until_day: null, marks_stopped: false, messages: [] }], 10)).toHaveLength(10)
    expect(expandPhases([], 10)).toEqual([])
  })

  it('é a cadência padrão e planeja dia 1 com o modelo fora da janela', () => {
    const f = planNextFollowup(cfg, { stage: 'Em atendimento (IA)', klass: null, from: now, lastCustomerAt: null, step: 1, stepsSentToLead: 0, scale: 1, approvedTemplates: new Set(['velar_retomada_1']), vars: { nome: 'Ana' } })
    expect(f).toMatchObject({ cadenceId: 'c-reengajamento', kind: 'template', template: 'velar_retomada_1', day: 1, marksStopped: false })
    const m = planNextFollowup(cfg, { stage: 'Em atendimento (IA)', klass: null, from: now, lastCustomerAt: null, step: 15, stepsSentToLead: 14, scale: 1, approvedTemplates: new Set(), vars: {}, cadenceId: 'c-reengajamento' })
    expect(m).toMatchObject({ day: 30, marksStopped: true })
  })

  it('o limite geral por lead não corta a cadência por fases', () => {
    const f = planNextFollowup(cfg, { stage: null, klass: null, from: now, lastCustomerAt: null, step: 10, stepsSentToLead: cfg.followup.max_steps_per_lead, scale: 1, approvedTemplates: new Set(), vars: {}, cadenceId: 'c-reengajamento' })
    expect(f?.step).toBe(10)
  })
})

describe('IA atende só até Compareceu', () => {
  it('Orçamento, Fechou e o funil Base de recorrência são da equipe', () => {
    expect(humanStageReason(cfg, { stage: 'Orçamento', pipeline: 'Funil Velar' })).toContain('Orçamento')
    expect(humanStageReason(cfg, { stage: 'fechou', pipeline: 'Funil Velar' })).toBeTruthy()
    expect(humanStageReason(cfg, { stage: 'Novo paciente', pipeline: 'Base de recorrência' })).toContain('Base de recorrência')
    expect(humanStageReason(cfg, { stage: 'Compareceu', pipeline: 'Funil Velar' })).toBeNull()
    expect(humanStageReason(cfg, { stage: null, pipeline: null })).toBeNull()
  })

  it('a IA não responde quem está em etapa da equipe, mas o pedido de saída continua valendo', () => {
    expect(gateInbound(cfg, 'clinica', 'quero remarcar', now, { stage: 'Fechou', pipeline: 'Funil Velar' })?.kind).toBe('human_stage')
    expect(gateInbound(cfg, 'clinica', 'parar', now, { stage: 'Fechou', pipeline: 'Funil Velar' })?.kind).toBe('opt_out')
    expect(gateInbound(cfg, 'clinica', 'quanto custa?', now, { stage: 'Compareceu', pipeline: 'Funil Velar' })).toBeNull()
  })

  it('a validação avisa etapa da equipe que não existe no funil', () => {
    const c = normalizeConfig({ ...cfg, human_stages: ['Orçamento', 'Pós-venda'] })
    expect(validateConfig(c, STAGES).join(' ')).toContain('Pós-venda')
  })
})

describe('Base de recorrência', () => {
  const target = { id: 'p2', stages: [{ id: 'b', name: 'Retorno ou manutenção', position: 1 }, { id: 'a', name: 'Novo paciente', position: 0 }] }
  const base = { cfg: cfg.recurrence, stage: 'Fechou', pipeline: 'Funil Velar', target, alreadyThere: false }

  it('ao ir para Fechou, cria card na primeira etapa do funil de recorrência', () => {
    expect(decideRecurrence(base)).toEqual({ create: true, stageId: 'a', stageName: 'Novo paciente' })
    expect(decideRecurrence({ ...base, cfg: { ...cfg.recurrence, stage: 'retorno ou manutencao' } })).toMatchObject({ create: true, stageId: 'b' })
  })

  it('outras etapas, recorrência desligada ou card já no funil: nada, sem aviso', () => {
    expect(decideRecurrence({ ...base, stage: 'Orçamento' })).toMatchObject({ create: false, notify: false })
    expect(decideRecurrence({ ...base, cfg: { ...cfg.recurrence, enabled: false } })).toMatchObject({ create: false, notify: false })
    expect(decideRecurrence({ ...base, pipeline: 'Base de recorrência' })).toMatchObject({ create: false, notify: false })
  })

  it('funil inexistente, etapa errada ou paciente já na base: não cria e avisa', () => {
    expect(decideRecurrence({ ...base, target: null })).toMatchObject({ create: false, notify: true })
    expect(decideRecurrence({ ...base, alreadyThere: true })).toMatchObject({ create: false, notify: true })
    expect(decideRecurrence({ ...base, cfg: { ...cfg.recurrence, stage: 'Não existe' } })).toMatchObject({ create: false, notify: true })
  })
})

describe('linha pela origem do lead', () => {
  it('campanha ou formulário com "Laisy" cai na linha da Dra. Laisy, mesmo com mensagem genérica', () => {
    expect(detectLineFromConfig(cfg, { origins: ['[VELAR] Laisy - Harmonização - Lift 4'], text: 'oi, quero saber o valor' })).toEqual({ line: 'laisy', by: 'origem' })
  })
  it('origem da clínica vence palavra da Laisy na mensagem', () => {
    expect(detectLineFromConfig(cfg, { origins: ['Clínica Velar - Botox'], text: 'vi a Dra. Laisy' })).toEqual({ line: 'clinica', by: 'origem' })
  })
  it('campo "Linha" com o nome exato vence palavras', () => {
    expect(detectLineFromConfig(cfg, { origins: ['Dra. Laisy', 'campanha clínica'], text: '' }).line).toBe('laisy')
  })
  it('sem origem: palavras da mensagem; sem nada: linha padrão', () => {
    expect(detectLineFromConfig(cfg, { origins: [], text: 'Queria uma avaliação com a Dra. Laisy' })).toEqual({ line: 'laisy', by: 'mensagem' })
    expect(detectLineFromConfig(cfg, { origins: [null, ''], text: 'oi' })).toEqual({ line: cfg.default_line, by: 'padrao' })
  })
})

describe('palavras proibidas', () => {
  it('"médica" em qualquer linha, sem acento, maiúscula ou plural', () => {
    expect(forbiddenInReply('A Dra. Laisy é MEDICA esteta', cfg, 'laisy')).toEqual(['médica'])
    expect(forbiddenInReply('Nossos médicos atendem', cfg, 'clinica')).toEqual(['médico'])
  })
  it('palavra dentro de outra não conta', () => {
    expect(forbiddenInReply('Não use medicamento antes', cfg, 'clinica')).toEqual([])
  })
  it('"Laisy" só é proibida na linha da Clínica', () => {
    expect(forbiddenInReply('Posso agendar com a Dra. Laisy', cfg, 'clinica')).toEqual(['Laisy'])
    expect(forbiddenInReply('Posso agendar com a Dra. Laisy', cfg, 'laisy')).toEqual([])
  })
  it('entram no prompt da IA', () => {
    const p = buildConfigPrompt(cfg, 'clinica', { firstReply: false })
    expect(p).toContain('<palavras_proibidas>')
    expect(p).toContain('Laisy')
    expect(p).toContain('médica')
  })
})

describe('regras por canal nos textos padrão', () => {
  const clinica = cfg.lines.find((l) => l.key === 'clinica')!
  const laisy = cfg.lines.find((l) => l.key === 'laisy')!
  it('Clínica: qualquer profissional e sem citar a Dra. Laisy', () => {
    expect(clinica.rules.toLowerCase()).toContain('qualquer profissional')
  })
  it('Dra. Laisy: foco em harmonização (Lift 4, harmonização completa) e nunca "médica"', () => {
    expect(laisy.rules).toContain('Lift 4')
    expect(laisy.rules.toLowerCase()).toContain('harmonização completa')
    expect(forbiddenInReply(laisy.rules.replace(/não é médica/gi, ''), cfg, 'laisy')).toEqual([])
  })
})

describe('configuração salva antes de 22/12 (versão 1)', () => {
  /* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unused-vars -- fixture solta de JSON salvo */
  const v1 = () => {
    const c = structuredClone(DEFAULT_CONFIG) as unknown as Record<string, any>
    c.version = 1
    c.lines = c.lines.map((l: any) => {
      const { origin_keywords: _o, forbidden_terms: _f, ...rest } = l
      return { ...rest, rules: V1_LINE_RULES[l.key] ?? l.rules }
    })
    c.stage_rules = c.stage_rules
      .filter((r: any) => !['parou_de_responder', 'pediu_para_sair'].includes(r.event))
      .map((r: any) => (r.id === 's-sem-resposta' ? { ...r, to_stage: 'Perdido', loss_reason: 'Sem resposta' } : r))
    c.followup.cadences = c.followup.cadences.filter((x: any) => x.id !== 'c-reengajamento').map((x: any) => ({ ...x, enabled: true }))
    c.limits.never = [V1_NEVER_MEDICA, 'Prometer resultado']
    delete c.human_stages
    delete c.human_pipelines
    delete c.recurrence
    delete c.limits.forbidden_terms
    return c
  }

  it('ganha as regras novas sem perder o que a clínica mudou', () => {
    const raw = v1()
    raw.lines[1].rules = 'Texto que a clínica escreveu'
    const c = normalizeConfig(raw)
    expect(c.version).toBe(2)
    expect(c.lines[0].rules).toBe(cfg.lines[0].rules)
    expect(c.lines[1].rules).toBe('Texto que a clínica escreveu')
    expect(c.lines.find((l) => l.key === 'clinica')!.forbidden_terms).toContain('Laisy')
    expect(c.stage_rules.find((r) => r.id === 's-sem-resposta')).toMatchObject({ to_stage: STAGE_NOT_NOW })
    expect(c.stage_rules.map((r) => r.event)).toEqual(expect.arrayContaining(['parou_de_responder', 'pediu_para_sair']))
    expect(c.followup.cadences[0].id).toBe('c-reengajamento')
    expect(c.followup.cadences.filter((x) => ['c-quente', 'c-padrao', 'c-frio'].includes(x.id)).every((x) => !x.enabled)).toBe(true)
    expect(c.limits.never).toEqual([cfg.limits.never.find((n) => n.includes('médic')), 'Prometer resultado'])
    expect(c.human_stages).toEqual(['Orçamento', 'Fechou'])
    expect(c.recurrence.enabled).toBe(true)
    expect(c.limits.forbidden_terms).toContain('médica')
  })

  it('"sem resposta" que a clínica mudou fica como está; atualizar duas vezes não duplica', () => {
    const raw = v1()
    raw.stage_rules = raw.stage_rules.map((r: any) => (r.id === 's-sem-resposta' ? { ...r, to_stage: 'Qualificado' } : r))
    const once = upgradeConfig(raw)
    const twice = normalizeConfig(normalizeConfig(once))
    expect(twice.stage_rules.find((r) => r.id === 's-sem-resposta')!.to_stage).toBe('Qualificado')
    expect(twice.followup.cadences.filter((x) => x.id === 'c-reengajamento')).toHaveLength(1)
    expect(twice.stage_rules.filter((r) => r.event === 'parou_de_responder')).toHaveLength(1)
  })
})

describe('estrutura para criar', () => {
  const funnel = {
    id: 'p1',
    name: 'Funil Velar',
    stages: ['Lead novo', 'Em atendimento (IA)', 'Agendado', 'Fechou', 'Perdido'].map((name, position) => ({ id: `s${position}`, name, position, stage_type: name === 'Fechou' ? 'won' : name === 'Perdido' ? 'lost' : 'open' })),
  }

  it('etapa nova entra antes de Perdido e Perdido anda uma posição', () => {
    const p = planStructure({ funnel, pipelines: ['Funil Velar'], tags: [] })
    expect(p.notNow).toEqual({ position: 4, shift: [{ id: 's4', position: 5 }] })
    expect(p.createRecurrencePipeline).toBe(true)
    expect(p.missingTags).toEqual(INTEREST_TAGS)
    expect(p.done).toBe(false)
  })

  it('não recria o que existe (sem diferença de acento ou maiúscula)', () => {
    const f2 = { ...funnel, stages: [...funnel.stages, { id: 'x', name: 'teve interesse, mas nao agora', position: 9, stage_type: 'open' }] }
    const p = planStructure({ funnel: f2, pipelines: ['base de recorrencia'], tags: INTEREST_TAGS.map((t) => t.toUpperCase()) })
    expect(p).toEqual({ notNow: null, createRecurrencePipeline: false, missingTags: [], done: true })
  })

  it('funil sem etapa de perda: etapa nova vai para o fim', () => {
    const f3 = { ...funnel, stages: funnel.stages.slice(0, 4) }
    expect(planStructure({ funnel: f3, pipelines: [], tags: [] }).notNow).toEqual({ position: 4, shift: [] })
  })

  it('as 9 etiquetas combinadas', () => {
    expect(INTEREST_TAGS).toEqual(['Harmonização', 'Boca/Preenchimento labial', 'Botox', 'Melasma', 'Qualidade de pele', 'Skin', 'Sol Velar', 'Corporal', 'Tricologia'])
  })
})
