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

export type StageEvent =
  | 'primeira_resposta'
  | 'qualificado'
  | 'preferencia_agenda'
  | 'desqualificado'
  | 'parou_de_responder'
  | 'followup_encerrado'
  | 'pediu_para_sair'
export const STAGE_EVENTS: StageEvent[] = [
  'primeira_resposta',
  'qualificado',
  'preferencia_agenda',
  'desqualificado',
  'parou_de_responder',
  'followup_encerrado',
  'pediu_para_sair',
]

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

/** Mensagem de uma fase de reengajamento. As mensagens da fase se revezam, uma por envio. */
export interface PhaseMessage {
  text: string
  template: string
}

/**
 * Fase de uma cadência de reengajamento (reunião de 22/12): "1 por dia por 7 dias, depois 1 a cada 3 dias até
 * 30 dias, depois 1 por mês". Os dias contam a partir da última mensagem nossa sem resposta.
 */
export interface ReengagePhase {
  /** Intervalo entre as mensagens desta fase, em dias. */
  every_days: number
  /** Até que dia sem resposta a fase vale. null = sem fim (a cadência termina pelo teto de mensagens). */
  until_day: number | null
  /** Ao mandar a primeira mensagem desta fase, aplica a regra de etapa "parou de responder". */
  marks_stopped: boolean
  messages: PhaseMessage[]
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
  /** Com fases, os passos saem das fases (expandPhases) e `steps` é ignorado. */
  phases?: ReengagePhase[]
  /** Teto de mensagens da cadência por fases (no lugar do limite geral por lead). */
  max_messages?: number
}

/** Passo calculado de uma cadência por fases. */
export interface ExpandedStep extends FollowupStep {
  /** Índice da fase (0 = primeira). */
  phase: number
  /** É a primeira mensagem da fase. */
  enters_phase: boolean
  /** Dias desde a última mensagem nossa até este passo. */
  day: number
}

/**
 * Transforma as fases em passos "depois de X horas". A primeira mensagem de uma fase nova sai no dia em que a fase
 * anterior termina (se ainda não passou); as seguintes, a cada `every_days`. Ex.: [1 dia até 7] [3 dias até 30]
 * [30 dias sem fim] → dias 1..7, 10, 13, ..., 28, 30, 60, 90...
 */
export function expandPhases(phases: ReengagePhase[], maxMessages: number): ExpandedStep[] {
  const out: ExpandedStep[] = []
  let elapsed = 0
  let boundary = 0
  for (let pi = 0; pi < phases.length && out.length < maxMessages; pi++) {
    const ph = phases[pi]
    const every = Math.max(0.25, ph.every_days)
    let k = 0
    while (out.length < maxMessages) {
      const next = k === 0 && boundary > elapsed ? boundary : elapsed + every
      if (ph.until_day !== null && next > ph.until_day + 1e-9) break
      const msg = ph.messages.length ? ph.messages[k % ph.messages.length] : { text: '', template: '' }
      out.push({ after_hours: Math.round((next - elapsed) * 24 * 100) / 100, text: msg.text, template: msg.template, phase: pi, enters_phase: k === 0, day: next })
      elapsed = next
      k++
    }
    if (ph.until_day === null) break
    boundary = ph.until_day
  }
  return out
}

/** Passos efetivos da cadência: das fases, se houver; senão os passos fixos. */
export function cadenceSteps(c: Pick<Cadence, 'steps' | 'phases' | 'max_messages'>): ExpandedStep[] {
  if (c.phases?.length) return expandPhases(c.phases, c.max_messages ?? DEFAULT_MAX_PHASE_MESSAGES)
  let day = 0
  return c.steps.map((s) => {
    day += s.after_hours / 24
    return { ...s, phase: 0, enters_phase: false, day }
  })
}

/** Limite de mensagens que vale para a cadência: o dela (por fases) ou o geral por lead. */
export function cadenceLimit(c: Pick<Cadence, 'phases' | 'max_messages'>, followup: Pick<Followup, 'max_steps_per_lead'>): number {
  return c.phases?.length ? (c.max_messages ?? DEFAULT_MAX_PHASE_MESSAGES) : followup.max_steps_per_lead
}

export const DEFAULT_MAX_PHASE_MESSAGES = 26
export const MAX_PHASE_MESSAGES = 60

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
  /** Palavras na primeira mensagem da paciente que definem a linha. */
  entry_keywords: string[]
  /**
   * Palavras na origem do lead (nome da campanha, do anúncio ou do formulário, ou o campo "Linha") que definem a
   * linha. A origem vale antes da primeira mensagem. Ex.: campanhas do perfil da Dra. Laisy têm "Laisy" no nome.
   */
  origin_keywords: string[]
  /** Palavras que a IA nunca escreve nesta linha (ex.: "Laisy" na linha da Clínica). A resposta fica para a recepção. */
  forbidden_terms: string[]
  /** Regras específicas da linha, em texto. */
  rules: string
}

/** Base de recorrência: ao marcar "Fechou", o paciente ganha um card neste funil e passa a ser da equipe. */
export interface Recurrence {
  enabled: boolean
  /** Etapa que dispara (no funil de atendimento). */
  trigger_stage: string
  /** Funil de destino. */
  pipeline: string
  /** Etapa de destino ('' = primeira do funil). */
  stage: string
}

export interface AgentConfig {
  version: 2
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
  /**
   * Etapas em que a IA não responde nem manda follow-up: daqui em diante é a equipe (reunião de 22/12: a IA atende
   * até "Compareceu"; de "Orçamento" e "Fechou" em diante, humano).
   */
  human_stages: string[]
  /** Funis inteiros em que a IA não atende (ex.: Base de recorrência). */
  human_pipelines: string[]
  recurrence: Recurrence
  followup: Followup
  limits: {
    never: string[]
    handoff_keywords: string[]
    optout_keywords: string[]
    /** Palavras que a IA nunca escreve em nenhuma linha (ex.: "médica"). A resposta fica para a recepção revisar. */
    forbidden_terms: string[]
  }
}

export const RECURRENCE_PIPELINE = 'Base de recorrência'
export const STAGE_NOT_NOW = 'Teve interesse, mas não agora'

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

// ---------- Textos e regras da reunião de 22/12 com o Weverthon ----------

export const LINE_RULES_CLINICA =
  'Lead que chegou pelo Instagram ou pelo WhatsApp da Clínica Velar. Agende a avaliação com qualquer profissional da equipe, no dia e turno que servirem para a pessoa. Não cite nem ofereça a Dra. Laisy; se a pessoa pedir por ela, diga que a recepção confere a agenda e passe para a equipe. Quando perguntarem preço, informe o valor da base de conhecimento e explique que o valor final é confirmado na avaliação. Depois qualifique e proponha agendar.'

export const LINE_RULES_LAISY =
  'Lead que chegou pelo perfil da Dra. Laisy. O foco é harmonização facial: Lift 4 (lift estruturado) e harmonização completa. Não puxe a conversa para boca ou lábios; se a pessoa perguntar, responda e volte para a avaliação de harmonização. Não informe preço de procedimento: o plano e o valor são definidos na Consulta de Avaliação com a Dra. Laisy. A Dra. Laisy é especialista em harmonização facial e não é médica.'

export const PERSONA_INSTRUCTIONS =
  'A Clínica Velar fica em Caruaru/PE. Ninguém da equipe é chamado de médico ou médica. Chame a pessoa pelo primeiro nome quando souber. Se perguntarem se é robô, diga que é o atendimento virtual e que a equipe acompanha a conversa.'

export const NEVER_MEDICA = 'Chamar alguém da equipe de médico ou médica (a Dra. Laisy não é médica)'

export const STAGE_RULES_V2: StageRule[] = [
  { id: 's-parou', event: 'parou_de_responder', enabled: true, to_stage: STAGE_NOT_NOW, from_stages: [] },
  { id: 's-sem-resposta', event: 'followup_encerrado', enabled: true, to_stage: STAGE_NOT_NOW, from_stages: [], loss_reason: '' },
  { id: 's-saiu', event: 'pediu_para_sair', enabled: true, to_stage: 'Perdido', from_stages: [], loss_reason: 'Pediu para não receber mensagens' },
]

export const REENGAGE_CADENCE: Cadence = {
  id: 'c-reengajamento',
  name: 'Parou de responder: 1 por dia por 7 dias, a cada 3 dias até 30, depois 1 por mês',
  enabled: true,
  stages: [],
  classes: [],
  steps: [],
  max_messages: DEFAULT_MAX_PHASE_MESSAGES,
  phases: [
    {
      every_days: 1,
      until_day: 7,
      marks_stopped: false,
      messages: [
        { text: 'Oi, {{nome}}! Ficou com alguma dúvida sobre {{procedimento}}? Posso te ajudar por aqui.', template: 'velar_retomada_1' },
        { text: 'Oi, {{nome}}! Quer que eu veja um horário para a sua avaliação? Me diz o dia e o turno que ficam melhores.', template: 'velar_retomada_1' },
      ],
    },
    {
      every_days: 3,
      until_day: 30,
      marks_stopped: false,
      messages: [{ text: 'Oi, {{nome}}! Passando para saber se ainda quer cuidar de {{procedimento}}. É só me responder por aqui.', template: 'velar_retomada_2' }],
    },
    {
      every_days: 30,
      until_day: null,
      marks_stopped: true,
      messages: [{ text: 'Oi, {{nome}}! Tem novidade na Clínica Velar este mês. Se quiser saber, é só me chamar por aqui.', template: 'velar_retomada_mensal' }],
    },
  ],
}

export const DEFAULT_CONFIG: AgentConfig = {
  version: 2,
  lines: [
    {
      key: 'clinica',
      label: 'Clínica',
      mode: 'draft',
      entry_keywords: ['quero saber o valor', 'valor de', 'valor do', 'quanto custa', 'quanto é', 'preço'],
      origin_keywords: ['clínica', 'clinica'],
      forbidden_terms: ['Laisy'],
      rules: LINE_RULES_CLINICA,
    },
    {
      key: 'laisy',
      label: 'Dra. Laisy',
      mode: 'draft',
      entry_keywords: ['dra. laisy', 'dra laisy', 'avaliação com a dra'],
      origin_keywords: ['laisy'],
      forbidden_terms: [],
      rules: LINE_RULES_LAISY,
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
    instructions: PERSONA_INSTRUCTIONS,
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
    ...STAGE_RULES_V2,
  ],
  protected_stages: [...ALWAYS_PROTECTED_STAGES],
  human_stages: ['Orçamento', 'Fechou'],
  human_pipelines: [RECURRENCE_PIPELINE],
  recurrence: { enabled: true, trigger_stage: 'Fechou', pipeline: RECURRENCE_PIPELINE, stage: '' },
  followup: {
    max_steps_per_lead: 5,
    cadences: [
      REENGAGE_CADENCE,
      {
        id: 'c-quente',
        name: 'Quente: retomada rápida',
        enabled: false,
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
        enabled: false,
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
        enabled: false,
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
      NEVER_MEDICA,
      'Inventar preço, horário livre, chave PIX ou link de pagamento',
      'Criticar outras clínicas',
    ],
    handoff_keywords: ['reclamação', 'processo', 'advogado', 'alergia', 'reação', 'dor', 'falar com atendente', 'falar com uma pessoa'],
    optout_keywords: ['parar', 'pare', 'sair', 'stop', 'cancelar', 'descadastrar'],
    forbidden_terms: ['médica', 'médico', 'medicina'],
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

// Textos padrão da versão 1 (até 21/12). A atualização para a v2 só troca o que ainda está igual ao padrão antigo:
// o que a equipe editou fica como está.
export const V1_LINE_RULES: Record<string, string> = {
  clinica:
    'Linha da Clínica (procedimentos com a equipe). Quando perguntarem preço, informe o valor da base de conhecimento e explique que o valor final é confirmado na avaliação. Depois qualifique e proponha agendar.',
  laisy:
    'Linha da Dra. Laisy. Não informe preço de procedimento: o plano e o valor são definidos na avaliação. Conduza para a Consulta de Avaliação com a Dra. Laisy.',
}
const V1_PERSONA_INSTRUCTIONS =
  'A Clínica Velar fica em Caruaru/PE. A Dra. Laisy Velar é especialista em harmonização facial e skincare e não é médica. Chame a pessoa pelo primeiro nome quando souber. Se perguntarem se é robô, diga que é o atendimento virtual e que a equipe acompanha a conversa.'
export const V1_NEVER_MEDICA = 'Dizer que a Dra. Laisy é médica'
const V1_CADENCE_IDS = ['c-quente', 'c-padrao', 'c-frio']

/**
 * Configuração salva antes da reunião de 22/12 (versão 1) → versão 2: regras por canal nas linhas da Clínica e da
 * Dra. Laisy, cadência de reengajamento no lugar das três antigas (que ficam desligadas), regras "parou de
 * responder" e "pediu para sair", e "sem resposta" deixa de ir para Perdido. Só mexe no que está igual ao padrão
 * antigo. Os campos novos (etapas da equipe, recorrência, palavras proibidas) vêm do padrão na normalização.
 */
export function upgradeConfig(raw: Record<string, unknown>): Record<string, unknown> {
  if (raw.version === 2) return raw
  const out: Record<string, unknown> = { ...raw, version: 2 }
  const d = DEFAULT_CONFIG
  if (Array.isArray(raw.lines)) {
    out.lines = raw.lines.map((l) => {
      if (!isObj(l)) return l
      const def = d.lines.find((x) => x.key === l.key)
      if (!def) return l
      const next: Record<string, unknown> = { ...l }
      if (typeof l.rules === 'string' && l.rules.trim() === V1_LINE_RULES[def.key]) next.rules = def.rules
      if (!Array.isArray(l.origin_keywords)) next.origin_keywords = def.origin_keywords
      if (!Array.isArray(l.forbidden_terms)) next.forbidden_terms = def.forbidden_terms
      return next
    })
  }
  if (isObj(raw.persona) && typeof raw.persona.instructions === 'string' && raw.persona.instructions.trim() === V1_PERSONA_INSTRUCTIONS) {
    out.persona = { ...raw.persona, instructions: PERSONA_INSTRUCTIONS }
  }
  if (Array.isArray(raw.stage_rules)) {
    const rules = raw.stage_rules.filter(isObj).map((r) =>
      r.id === 's-sem-resposta' && r.event === 'followup_encerrado' && r.to_stage === 'Perdido' && r.loss_reason === 'Sem resposta'
        ? { ...r, to_stage: STAGE_NOT_NOW, loss_reason: '' }
        : r,
    )
    for (const nr of STAGE_RULES_V2) if (!rules.some((r) => r.event === nr.event)) rules.push(structuredClone(nr) as unknown as Record<string, unknown>)
    out.stage_rules = rules
  }
  if (isObj(raw.followup) && Array.isArray(raw.followup.cadences)) {
    const cads = raw.followup.cadences.filter(isObj)
    if (!cads.some((c) => c.id === REENGAGE_CADENCE.id)) {
      out.followup = {
        ...raw.followup,
        cadences: [structuredClone(REENGAGE_CADENCE), ...cads.map((c) => (V1_CADENCE_IDS.includes(String(c.id)) ? { ...c, enabled: false } : c))],
      }
    }
  }
  if (isObj(raw.limits) && Array.isArray(raw.limits.never)) {
    out.limits = { ...raw.limits, never: raw.limits.never.map((n) => (n === V1_NEVER_MEDICA ? NEVER_MEDICA : n)) }
  }
  return out
}

function normPhases(v: unknown): ReengagePhase[] | undefined {
  if (!Array.isArray(v)) return undefined
  return v
    .filter(isObj)
    .slice(0, 6)
    .map((ph) => ({
      every_days: num(ph.every_days, 1, 0.25, 120),
      until_day: ph.until_day === null || ph.until_day === undefined || ph.until_day === '' ? null : num(ph.until_day, 30, 1, 3650),
      marks_stopped: bool(ph.marks_stopped, false),
      messages: Array.isArray(ph.messages)
        ? ph.messages.filter(isObj).slice(0, 50).map((m) => ({ text: str(m.text, '', 1000), template: str(m.template, '', 120).trim() }))
        : [],
    }))
}

export function normalizeConfig(input: unknown): AgentConfig {
  const d = DEFAULT_CONFIG
  if (!isObj(input)) return structuredClone(d)
  const raw = upgradeConfig(input)
  const lines = Array.isArray(raw.lines)
    ? raw.lines.filter(isObj).slice(0, 10).map((l, i) => ({
        key: str(l.key, `linha${i + 1}`, 40).trim() || `linha${i + 1}`,
        label: str(l.label, `Linha ${i + 1}`, 80),
        mode: oneOf(l.mode, ['off', 'draft', 'auto'] as const, 'draft'),
        entry_keywords: strList(l.entry_keywords, []),
        origin_keywords: strList(l.origin_keywords, []),
        forbidden_terms: strList(l.forbidden_terms, []),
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
        ...(() => {
          const phases = normPhases(c.phases)
          return phases?.length ? { phases, max_messages: num(c.max_messages, DEFAULT_MAX_PHASE_MESSAGES, 1, MAX_PHASE_MESSAGES) } : {}
        })(),
      }))
    : structuredClone(d.followup.cadences)

  const persona = isObj(raw.persona) ? raw.persona : {}
  const limits = isObj(raw.limits) ? raw.limits : {}
  const protectedStages = Array.from(new Set([...ALWAYS_PROTECTED_STAGES, ...strList(raw.protected_stages, d.protected_stages)]))
  const rec = isObj(raw.recurrence) ? raw.recurrence : {}

  return {
    version: 2,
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
    human_stages: strList(raw.human_stages, d.human_stages),
    human_pipelines: strList(raw.human_pipelines, d.human_pipelines),
    recurrence: {
      enabled: bool(rec.enabled, d.recurrence.enabled),
      trigger_stage: str(rec.trigger_stage, d.recurrence.trigger_stage, 80).trim() || d.recurrence.trigger_stage,
      pipeline: str(rec.pipeline, d.recurrence.pipeline, 80).trim() || d.recurrence.pipeline,
      stage: str(rec.stage, d.recurrence.stage, 80).trim(),
    },
    followup: { cadences, max_steps_per_lead: num(fu.max_steps_per_lead, d.followup.max_steps_per_lead, 1, 20) },
    limits: {
      never: strList(limits.never, d.limits.never),
      handoff_keywords: strList(limits.handoff_keywords, d.limits.handoff_keywords),
      optout_keywords: strList(limits.optout_keywords, d.limits.optout_keywords),
      forbidden_terms: strList(limits.forbidden_terms, d.limits.forbidden_terms),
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
    if (cad.phases?.length) {
      cad.phases.forEach((ph, i) => {
        if (!ph.messages.some((m) => m.text || m.template)) issues.push(`Cadência "${cad.name}", fase ${i + 1}: sem mensagem.`)
        if (ph.until_day !== null && i < cad.phases!.length - 1 && cad.phases![i + 1].until_day !== null && cad.phases![i + 1].until_day! <= ph.until_day)
          issues.push(`Cadência "${cad.name}": a fase ${i + 2} precisa terminar depois da fase ${i + 1}.`)
      })
      continue
    }
    cad.steps.forEach((s, i) => {
      if (!s.text && !s.template) issues.push(`Cadência "${cad.name}", passo ${i + 1}: sem texto e sem modelo.`)
    })
  }
  if (stageNames.length) {
    for (const h of c.human_stages) if (!stages.has(h)) issues.push(`A etapa da equipe "${h}" não existe no funil.`)
  }
  if (c.qualification.thresholds.morno > c.qualification.thresholds.quente) issues.push('A faixa "morno" precisa ser menor que a "quente".')
  if (!c.lines.length) issues.push('Cadastre ao menos uma linha de atendimento.')
  return issues
}
