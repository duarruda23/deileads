// Configuração da IA de autoatendimento editável pela equipe (tela "IA de autoatendimento").
// Fica em ai_agent_settings.config (JSONB) e cada gravação gera uma versão em ai_agent_config_versions.
// Puro: sem banco e sem rede. normalizeConfig aceita qualquer coisa vinda do banco ou da tela e devolve uma
// configuração completa e válida, preenchendo o que faltar com DEFAULT_CONFIG.

export type LineMode = 'off' | 'draft' | 'auto'
export type LeadClass = 'quente' | 'morno' | 'frio' | 'desqualificado'

export const LEAD_CLASSES: LeadClass[] = ['quente', 'morno', 'frio', 'desqualificado']
export const LEAD_CLASS_LABELS: Record<LeadClass, string> = {
  quente: 'Quente',
  morno: 'Morno',
  frio: 'Frio',
  desqualificado: 'Desqualificado',
}

/** Campos que a IA coleta e grava no lead (ferramenta atualizar_lead). */
export const QUALIFICATION_FIELDS = ['procedimento', 'cidade', 'prazo', 'ja_fez', 'investimento', 'preferencia_agenda'] as const
export type QualificationField = (typeof QUALIFICATION_FIELDS)[number]

/** Nome do campo personalizado do lead onde cada resposta é gravada. */
export const QUALIFICATION_CUSTOM_FIELD: Record<QualificationField, string> = {
  procedimento: 'Procedimento de interesse',
  cidade: 'Cidade',
  prazo: 'Prazo',
  ja_fez: 'Já fez o procedimento',
  investimento: 'Investimento',
  preferencia_agenda: 'Preferência de agenda',
}

export const PRAZO_OPTIONS = ['esta_semana', 'este_mes', 'sem_pressa'] as const
export type Prazo = (typeof PRAZO_OPTIONS)[number]
export const PRAZO_LABELS: Record<Prazo, string> = { esta_semana: 'Esta semana', este_mes: 'Este mês', sem_pressa: 'Sem pressa' }

export interface QualificationQuestion {
  field: QualificationField
  /** Como a pergunta aparece na tela. */
  label: string
  /** Orientação para a IA perguntar de forma natural. */
  hint: string
  /** Conta para "qualificação completa". */
  required: boolean
}

/**
 * Regra de pontuação. Condições:
 * - prazo_igual: value = 'esta_semana' | 'este_mes' | 'sem_pressa'
 * - cidade_em: value = lista separada por vírgula (cidades atendidas)
 * - ja_fez: value = 'sim' | 'nao'
 * - conhece_valor: investimento informado (qualquer texto)
 * - preenchido: o campo `field` tem resposta
 */
export type ScoreCondition = 'prazo_igual' | 'cidade_em' | 'ja_fez' | 'conhece_valor' | 'preenchido'
export interface ScoreRule {
  id: string
  label: string
  condition: ScoreCondition
  field?: QualificationField
  value?: string
  points: number
}

export interface Qualification {
  questions: QualificationQuestion[]
  rules: ScoreRule[]
  /** Pontos mínimos para cada faixa. Abaixo de `morno` é frio. */
  thresholds: { quente: number; morno: number }
  /** Motivos que desqualificam (a IA marca pela ferramenta; aparecem como motivo de perda). */
  disqualify_reasons: string[]
}

export type StageEvent = 'primeira_resposta' | 'qualificado' | 'preferencia_agenda' | 'desqualificado' | 'followup_encerrado'
export const STAGE_EVENTS: StageEvent[] = ['primeira_resposta', 'qualificado', 'preferencia_agenda', 'desqualificado', 'followup_encerrado']

export interface StageRule {
  id: string
  event: StageEvent
  enabled: boolean
  /** Nome da etapa de destino no funil. */
  to_stage: string
  /** Só move se o lead estiver numa destas etapas (vazio = qualquer etapa não protegida). */
  from_stages: string[]
  /** Para 'qualificado': classificações aceitas. */
  classes?: LeadClass[]
  /** Cria tarefa para a recepção ao mover (ex.: confirmar no Clinicorp). */
  create_task?: string
  /** Motivo de perda gravado ao mover para etapa de perda. */
  loss_reason?: string
}

export interface FollowupStep {
  /** Horas depois da última mensagem nossa (passo 1) ou do passo anterior. */
  after_hours: number
  /** Texto livre (dentro da janela de 24 h). Aceita {{nome}} e {{procedimento}}. */
  text: string
  /** Modelo aprovado pela Meta para quando o passo cair fora da janela. */
  template: string
}

export interface Cadence {
  id: string
  name: string
  enabled: boolean
  /** Etapas em que a cadência vale (vazio = todas). */
  stages: string[]
  /** Classificações em que vale (vazio = todas, inclusive sem classificação). */
  classes: LeadClass[]
  steps: FollowupStep[]
}

export interface Followup {
  cadences: Cadence[]
  /** Teto de passos de follow-up por lead, somando todas as cadências. */
  max_steps_per_lead: number
  /** Ao terminar a cadência sem resposta, dispara a regra de etapa 'followup_encerrado'. */
}

export interface KnowledgeItem {
  id: string
  /** procedimento | preco | endereco | horario | pagamento | faq | outro */
  category: string
  title: string
  content: string
  /** Linha a que o item se aplica ('' = todas). */
  line: string
  /** Se o item tem preço: a IA pode citar? (linha Laisy: não). */
  can_quote_price: boolean
}

export interface LineSetting {
  key: string
  label: string
  mode: LineMode
  entry_keywords: string[]
  /** Regras específicas da linha, em texto. */
  rules: string
}

export interface AgentConfig {
  version: 1
  lines: LineSetting[]
  default_line: string
  /** Horário de atendimento da IA (0 = domingo). Fora dele vai a mensagem abaixo. */
  hours: { tz: string; days: Record<string, [number, number]> }
  out_of_hours_message: string
  persona: { name: string; tone: string; presentation: string; instructions: string }
  knowledge: KnowledgeItem[]
  qualification: Qualification
  stage_rules: StageRule[]
  /** Etapas que a IA nunca move um lead para (são da recepção). Sempre inclui as da lista fixa. */
  protected_stages: string[]
  followup: Followup
  limits: { never: string[]; handoff_keywords: string[]; optout_keywords: string[] }
}

/** Etapas da recepção: a IA nunca move para elas, nem que alguém configure. */
export const ALWAYS_PROTECTED_STAGES = ['Agendado', 'Compareceu', 'Orçamento', 'Fechou']

const BUSINESS_DAYS: Record<string, [number, number]> = {
  '1': [8, 19],
  '2': [8, 19],
  '3': [8, 19],
  '4': [8, 19],
  '5': [8, 19],
  '6': [8, 13],
}

export const DEFAULT_CONFIG: AgentConfig = {
  version: 1,
  lines: [
    {
      key: 'clinica',
      label: 'Clínica',
      mode: 'draft',
      entry_keywords: ['quero saber o valor', 'valor de', 'valor do', 'quanto custa', 'quanto é', 'preço'],
      rules:
        'Linha da Clínica (procedimentos com a equipe). Quando perguntarem preço, informe o valor da base de conhecimento e explique que o valor final é confirmado na avaliação. Depois qualifique e proponha agendar.',
    },
    {
      key: 'laisy',
      label: 'Dra. Laisy',
      mode: 'draft',
      entry_keywords: ['dra. laisy', 'dra laisy', 'avaliação com a dra'],
      rules:
        'Linha da Dra. Laisy. Não informe preço de procedimento: o plano e o valor são definidos na avaliação. Conduza para a Consulta de Avaliação com a Dra. Laisy.',
    },
  ],
  default_line: 'clinica',
  hours: { tz: 'America/Recife', days: BUSINESS_DAYS },
  out_of_hours_message:
    'Oi! Aqui é o atendimento virtual da Clínica Velar. Nosso horário é de segunda a sexta, das 8h às 19h, e sábado, das 8h às 13h. Deixe sua mensagem que a equipe responde assim que abrir.',
  persona: {
    name: 'Lizie',
    tone: 'Elegante, acolhedora e natural, como uma concierge de clínica de alto padrão no WhatsApp. Mensagens curtas, de 2 a 3 frases, terminando com uma pergunta.',
    presentation: 'atendimento virtual da Clínica Velar',
    instructions:
      'A Clínica Velar fica em Caruaru/PE. A Dra. Laisy Velar é especialista em harmonização facial e skincare e não é médica. Chame a pessoa pelo primeiro nome quando souber. Se perguntarem se é robô, diga que é o atendimento virtual e que a equipe acompanha a conversa.',
  },
  knowledge: [
    { id: 'k-endereco', category: 'endereco', title: 'Endereço', content: 'Av. Agamenon Magalhães, 1363, Caruaru/PE.', line: '', can_quote_price: false },
    {
      id: 'k-horario',
      category: 'horario',
      title: 'Horário de funcionamento',
      content: 'Segunda a sexta, das 8h às 19h. Sábado, das 8h às 13h. (Confirmar com a recepção.)',
      line: '',
      can_quote_price: false,
    },
    {
      id: 'k-preco-labios',
      category: 'preco',
      title: 'Uma Boca é Uma Boca (lábios, com a equipe)',
      content: 'R$ 1.490. Valor citado pela equipe em 03/12, a confirmar com a tabela do Weverthon.',
      line: 'clinica',
      can_quote_price: true,
    },
    {
      id: 'k-preco-botox',
      category: 'preco',
      title: 'Botox (com a equipe)',
      content: 'A partir de R$ 1.000. Valor citado pela equipe em 03/12, a confirmar com a tabela do Weverthon.',
      line: 'clinica',
      can_quote_price: true,
    },
    {
      id: 'k-avaliacao-laisy',
      category: 'procedimento',
      title: 'Consulta de Avaliação com a Dra. Laisy',
      content:
        'Vale R$ 590 e sai bonificada. Para reservar, taxa de compromisso de R$ 97, devolvida quando a pessoa comparece. Falar da taxa só quando a pessoa quiser marcar. A confirmar com o Weverthon.',
      line: 'laisy',
      can_quote_price: true,
    },
  ],
  qualification: {
    questions: [
      { field: 'procedimento', label: 'Procedimento ou o que quer melhorar', hint: 'Pergunte o que a pessoa quer cuidar ou melhorar.', required: true },
      { field: 'cidade', label: 'Cidade ou bairro', hint: 'Confirme de onde a pessoa é, porque a avaliação é presencial em Caruaru.', required: true },
      { field: 'prazo', label: 'Para quando pensa em fazer', hint: 'Esta semana, este mês ou sem pressa.', required: true },
      { field: 'ja_fez', label: 'Já fez esse procedimento antes', hint: 'Pergunte com naturalidade se já fez antes.', required: false },
      { field: 'investimento', label: 'Faixa de investimento ou se conhece o valor', hint: 'Não pressione; basta saber se já conhece o valor.', required: false },
      { field: 'preferencia_agenda', label: 'Melhor dia e turno para a avaliação', hint: 'Só quando a pessoa mostrar interesse em marcar.', required: false },
    ],
    rules: [
      { id: 'r-prazo', label: 'Quer fazer esta semana', condition: 'prazo_igual', value: 'esta_semana', points: 3 },
      { id: 'r-prazo-mes', label: 'Quer fazer este mês', condition: 'prazo_igual', value: 'este_mes', points: 2 },
      { id: 'r-cidade', label: 'Cidade atendida', condition: 'cidade_em', value: 'Caruaru, Gravatá, Bezerros, Santa Cruz do Capibaribe, Toritama', points: 2 },
      { id: 'r-valor', label: 'Conhece o valor', condition: 'conhece_valor', points: 2 },
      { id: 'r-ja-fez', label: 'Já fez antes', condition: 'ja_fez', value: 'sim', points: 1 },
    ],
    thresholds: { quente: 6, morno: 3 },
    disqualify_reasons: ['Fora da área de atendimento', 'Menor de idade', 'Só curiosidade', 'Procedimento que a clínica não faz'],
  },
  stage_rules: [
    { id: 's-primeira', event: 'primeira_resposta', enabled: true, to_stage: 'Em atendimento (IA)', from_stages: ['Lead novo'] },
    { id: 's-qualificado', event: 'qualificado', enabled: true, to_stage: 'Qualificado', from_stages: ['Lead novo', 'Em atendimento (IA)'], classes: ['quente', 'morno'] },
    {
      id: 's-agenda',
      event: 'preferencia_agenda',
      enabled: true,
      to_stage: 'Agendamento proposto',
      from_stages: ['Lead novo', 'Em atendimento (IA)', 'Qualificado'],
      create_task: 'Confirmar o horário da avaliação no Clinicorp',
    },
    { id: 's-desq', event: 'desqualificado', enabled: true, to_stage: 'Perdido', from_stages: [], loss_reason: '' },
    { id: 's-sem-resposta', event: 'followup_encerrado', enabled: true, to_stage: 'Perdido', from_stages: [], loss_reason: 'Sem resposta' },
  ],
  protected_stages: [...ALWAYS_PROTECTED_STAGES],
  followup: {
    max_steps_per_lead: 5,
    cadences: [
      {
        id: 'c-quente',
        name: 'Quente: retomada rápida',
        enabled: true,
        stages: [],
        classes: ['quente'],
        steps: [
          { after_hours: 1, text: 'Oi, {{nome}}! Consegui separar um tempinho pra você. Quer que eu veja um horário para a sua avaliação?', template: '' },
          { after_hours: 6, text: 'Oi de novo, {{nome}}! Me diz o dia e o turno que ficam melhores pra você e a recepção confirma.', template: '' },
          { after_hours: 24, text: '', template: 'velar_retomada_1' },
          { after_hours: 48, text: '', template: 'velar_encerramento' },
        ],
      },
      {
        id: 'c-padrao',
        name: 'Padrão: lead parou de responder',
        enabled: true,
        stages: [],
        classes: [],
        steps: [
          { after_hours: 2, text: 'Oi, {{nome}}! Ficou com alguma dúvida sobre {{procedimento}}? Posso te ajudar.', template: '' },
          { after_hours: 18, text: 'Oi de novo! Ainda quer marcar? Me diz o dia e o turno que ficam melhores pra você.', template: '' },
          { after_hours: 28, text: '', template: 'velar_retomada_1' },
          { after_hours: 72, text: '', template: 'velar_retomada_2' },
          { after_hours: 120, text: '', template: 'velar_encerramento' },
        ],
      },
      {
        id: 'c-frio',
        name: 'Frio: contato espaçado',
        enabled: true,
        stages: [],
        classes: ['frio'],
        steps: [
          { after_hours: 20, text: 'Oi, {{nome}}! Se quiser saber mais sobre {{procedimento}}, é só me chamar por aqui.', template: '' },
          { after_hours: 96, text: '', template: 'velar_retomada_2' },
          { after_hours: 168, text: '', template: 'velar_encerramento' },
        ],
      },
    ],
  },
  limits: {
    never: [
      'Fazer diagnóstico ou indicar tratamento',
      'Prometer resultado ou falar em cura',
      'Dizer que a Dra. Laisy é médica',
      'Inventar preço, horário livre, chave PIX ou link de pagamento',
      'Criticar outras clínicas',
    ],
    handoff_keywords: ['reclamação', 'processo', 'advogado', 'alergia', 'reação', 'dor', 'falar com atendente', 'falar com uma pessoa'],
    optout_keywords: ['parar', 'pare', 'sair', 'stop', 'cancelar', 'descadastrar'],
  },
}

// ---------- Normalização ----------

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const str = (v: unknown, fb: string, max = 4000) => (typeof v === 'string' ? v.slice(0, max) : fb)
const num = (v: unknown, fb: number, min: number, max: number) => {
  const n = Number(v)
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fb
}
const strList = (v: unknown, fb: string[], max = 50) =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').map((x) => x.trim().slice(0, 200)).filter(Boolean).slice(0, max) : fb
const bool = (v: unknown, fb: boolean) => (typeof v === 'boolean' ? v : fb)
const oneOf = <T extends string>(v: unknown, opts: readonly T[], fb: T): T => (typeof v === 'string' && (opts as readonly string[]).includes(v) ? (v as T) : fb)
let idSeq = 0
const id = (v: unknown, prefix: string) => (typeof v === 'string' && v ? v.slice(0, 60) : `${prefix}-${Date.now().toString(36)}-${idSeq++}`)

function normHours(v: unknown, fb: AgentConfig['hours']): AgentConfig['hours'] {
  if (!isObj(v)) return fb
  const days: Record<string, [number, number]> = {}
  if (isObj(v.days)) {
    for (const [k, r] of Object.entries(v.days)) {
      if (!/^[0-6]$/.test(k) || !Array.isArray(r) || r.length !== 2) continue
      const a = num(r[0], 8, 0, 24)
      const b = num(r[1], 18, 0, 24)
      if (b > a) days[k] = [a, b]
    }
  }
  return { tz: str(v.tz, fb.tz, 60) || fb.tz, days: isObj(v.days) ? days : fb.days }
}

export function normalizeConfig(raw: unknown): AgentConfig {
  const d = DEFAULT_CONFIG
  if (!isObj(raw)) return structuredClone(d)
  const lines = Array.isArray(raw.lines)
    ? raw.lines.filter(isObj).slice(0, 10).map((l, i) => ({
        key: str(l.key, `linha${i + 1}`, 40).trim() || `linha${i + 1}`,
        label: str(l.label, `Linha ${i + 1}`, 80),
        mode: oneOf(l.mode, ['off', 'draft', 'auto'] as const, 'draft'),
        entry_keywords: strList(l.entry_keywords, []),
        rules: str(l.rules, ''),
      }))
    : structuredClone(d.lines)
  const lineKeys = new Set(lines.map((l) => l.key))

  const q = isObj(raw.qualification) ? raw.qualification : {}
  const questions = Array.isArray(q.questions)
    ? q.questions.filter(isObj).filter((x) => (QUALIFICATION_FIELDS as readonly string[]).includes(String(x.field))).map((x) => ({
        field: x.field as QualificationField,
        label: str(x.label, QUALIFICATION_CUSTOM_FIELD[x.field as QualificationField], 120),
        hint: str(x.hint, '', 300),
        required: bool(x.required, false),
      }))
    : structuredClone(d.qualification.questions)
  const rules = Array.isArray(q.rules)
    ? q.rules.filter(isObj).slice(0, 30).map((r) => ({
        id: id(r.id, 'r'),
        label: str(r.label, '', 120),
        condition: oneOf(r.condition, ['prazo_igual', 'cidade_em', 'ja_fez', 'conhece_valor', 'preenchido'] as const, 'preenchido'),
        field: (QUALIFICATION_FIELDS as readonly string[]).includes(String(r.field)) ? (r.field as QualificationField) : undefined,
        value: typeof r.value === 'string' ? r.value.slice(0, 500) : undefined,
        points: num(r.points, 0, -20, 20),
      }))
    : structuredClone(d.qualification.rules)
  const th = isObj(q.thresholds) ? q.thresholds : {}
  let quente = num(th.quente, d.qualification.thresholds.quente, -50, 100)
  let morno = num(th.morno, d.qualification.thresholds.morno, -50, 100)
  if (morno > quente) [morno, quente] = [quente, morno]

  const stage_rules = Array.isArray(raw.stage_rules)
    ? raw.stage_rules.filter(isObj).slice(0, 30).map((r) => ({
        id: id(r.id, 's'),
        event: oneOf(r.event, STAGE_EVENTS, 'primeira_resposta'),
        enabled: bool(r.enabled, true),
        to_stage: str(r.to_stage, '', 80),
        from_stages: strList(r.from_stages, []),
        classes: Array.isArray(r.classes) ? (r.classes.filter((c) => (LEAD_CLASSES as string[]).includes(String(c))) as LeadClass[]) : undefined,
        create_task: typeof r.create_task === 'string' ? r.create_task.slice(0, 200) : undefined,
        loss_reason: typeof r.loss_reason === 'string' ? r.loss_reason.slice(0, 120) : undefined,
      }))
    : structuredClone(d.stage_rules)

  const fu = isObj(raw.followup) ? raw.followup : {}
  const cadences = Array.isArray(fu.cadences)
    ? fu.cadences.filter(isObj).slice(0, 20).map((c) => ({
        id: id(c.id, 'c'),
        name: str(c.name, 'Cadência', 120),
        enabled: bool(c.enabled, true),
        stages: strList(c.stages, []),
        classes: Array.isArray(c.classes) ? (c.classes.filter((x) => (LEAD_CLASSES as string[]).includes(String(x))) as LeadClass[]) : [],
        steps: Array.isArray(c.steps)
          ? c.steps.filter(isObj).slice(0, 10).map((s) => ({
              after_hours: num(s.after_hours, 24, 0.25, 24 * 60),
              text: str(s.text, '', 1000),
              template: str(s.template, '', 120).trim(),
            }))
          : [],
      }))
    : structuredClone(d.followup.cadences)

  const persona = isObj(raw.persona) ? raw.persona : {}
  const limits = isObj(raw.limits) ? raw.limits : {}
  const protectedStages = Array.from(new Set([...ALWAYS_PROTECTED_STAGES, ...strList(raw.protected_stages, d.protected_stages)]))

  return {
    version: 1,
    lines,
    default_line: lineKeys.has(String(raw.default_line)) ? String(raw.default_line) : (lines[0]?.key ?? ''),
    hours: normHours(raw.hours, d.hours),
    out_of_hours_message: str(raw.out_of_hours_message, d.out_of_hours_message, 1000),
    persona: {
      name: str(persona.name, d.persona.name, 60),
      tone: str(persona.tone, d.persona.tone, 1000),
      presentation: str(persona.presentation, d.persona.presentation, 200),
      instructions: str(persona.instructions, d.persona.instructions, 8000),
    },
    knowledge: Array.isArray(raw.knowledge)
      ? raw.knowledge.filter(isObj).slice(0, 200).map((k) => ({
          id: id(k.id, 'k'),
          category: str(k.category, 'outro', 40),
          title: str(k.title, '', 200),
          content: str(k.content, '', 2000),
          line: lineKeys.has(String(k.line)) ? String(k.line) : '',
          can_quote_price: bool(k.can_quote_price, false),
        }))
      : structuredClone(d.knowledge),
    qualification: {
      questions,
      rules,
      thresholds: { quente, morno },
      disqualify_reasons: strList(q.disqualify_reasons, d.qualification.disqualify_reasons),
    },
    stage_rules,
    protected_stages: protectedStages,
    followup: { cadences, max_steps_per_lead: num(fu.max_steps_per_lead, d.followup.max_steps_per_lead, 1, 20) },
    limits: {
      never: strList(limits.never, d.limits.never),
      handoff_keywords: strList(limits.handoff_keywords, d.limits.handoff_keywords),
      optout_keywords: strList(limits.optout_keywords, d.limits.optout_keywords),
    },
  }
}

/** Problemas que a tela mostra antes de salvar (não bloqueiam a normalização). */
export function validateConfig(c: AgentConfig, stageNames: string[]): string[] {
  const issues: string[] = []
  const stages = new Set(stageNames)
  for (const r of c.stage_rules) {
    if (!r.enabled) continue
    if (!r.to_stage) issues.push(`Regra de etapa "${r.event}" sem etapa de destino.`)
    else if (stageNames.length && !stages.has(r.to_stage)) issues.push(`A etapa "${r.to_stage}" não existe no funil.`)
    if (c.protected_stages.includes(r.to_stage)) issues.push(`"${r.to_stage}" é etapa da recepção: a IA não move leads para ela.`)
  }
  for (const cad of c.followup.cadences) {
    cad.steps.forEach((s, i) => {
      if (!s.text && !s.template) issues.push(`Cadência "${cad.name}", passo ${i + 1}: sem texto e sem modelo.`)
    })
  }
  if (c.qualification.thresholds.morno > c.qualification.thresholds.quente) issues.push('A faixa "morno" precisa ser menor que a "quente".')
  if (!c.lines.length) issues.push('Cadastre ao menos uma linha de atendimento.')
  return issues
}
