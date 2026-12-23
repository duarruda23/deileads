// Contrato das rotas da tela "IA de autoatendimento". Usado pelas rotas (src/app/api/ai-agent/...) e pela tela
// (src/app/(dashboard)/ia/...). Só tipos.
import type { AgentConfig, LeadClass, StageEvent } from './config'
import type { LeadAnswers, ScoreResult } from './automation'
import type { HandoffReason } from './rules'

/** GET /api/ai-agent/config */
export interface ConfigResponse {
  config: AgentConfig
  /** Liga/desliga geral da IA na conta. */
  enabled: boolean
  /** Número da versão atual (0 = nunca salva; mostrando o padrão). */
  version: number
  /** Dono ou administrador pode salvar. */
  canEdit: boolean
  /** Nomes das etapas do funil padrão, em ordem. */
  stages: string[]
  /** Modelos de mensagem da conta e o status na Meta (APPROVED, PENDING...). */
  templates: { name: string; status: string }[]
  versions: ConfigVersion[]
  /** Avisos de validateConfig sobre a configuração atual. */
  issues: string[]
}

export interface ConfigVersion {
  id: string
  version: number
  note: string | null
  enabled: boolean
  created_at: string
  created_by_name: string | null
}

/** PUT /api/ai-agent/config */
export interface SaveConfigRequest {
  config: AgentConfig
  enabled: boolean
  /** O que mudou, em uma frase (opcional; vai para o histórico). */
  note?: string
}
export type SaveConfigResponse = { ok: true; version: number; config: AgentConfig; issues: string[] } | { ok: false; error: string }

/** POST /api/ai-agent/config/restore */
export interface RestoreRequest {
  versionId: string
}
export type RestoreResponse = { ok: true; version: number } | { ok: false; error: string }

/** POST /api/ai-agent/simulate: nada é gravado e nada é enviado. */
export interface SimulateRequest {
  /** Configuração da tela, mesmo sem salvar. */
  config: AgentConfig
  line: string
  messages: { role: 'paciente' | 'ia'; text: string }[]
  /** Respostas que o lead já deu (o simulador guarda entre uma mensagem e outra). */
  answers: LeadAnswers
  /** Etapa atual do lead simulado. */
  stage: string | null
  /** Se false, não chama a IA: só recalcula pontuação, etapa e follow-up com as respostas dadas. */
  callModel: boolean
}

export interface SimulateResponse {
  /** Resposta da IA (null se não chamou ou deu erro). */
  reply: { text: string; handoff: { reason: HandoffReason; label: string; note: string } | null; updates: LeadAnswers } | null
  /** Motivo de não ter resposta (ex.: "ANTHROPIC_API_KEY não configurada"). */
  modelError: string | null
  /** Bloqueios aplicados antes da IA (fora do horário, palavra de passagem, parar/sair, linha desligada). */
  gate: { kind: 'out_of_hours' | 'handoff_keyword' | 'opt_out' | 'line_off' | 'human_stage'; message: string } | null
  /** Palavras proibidas que a IA escreveu: a resposta não sairia sozinha, ficaria para a recepção. */
  forbidden: string[]
  answers: LeadAnswers
  score: ScoreResult
  /** O que aconteceria com a etapa (na ordem em que a IA aplicaria). */
  stage: { from: string | null; to: string | null; steps: { event: StageEvent; moved: boolean; to?: string; reason: string; task?: string }[] }
  /** Próximo follow-up que seria agendado. */
  followup: {
    cadence: string
    step: number
    dueAt: string
    kind: 'free_text' | 'template'
    text: string | null
    template: string | null
    note: string
    day: number
    marksStopped: boolean
  } | null
}

/** GET /api/ai-agent/log?contact=<id>&limit=100 */
export interface LogResponse {
  decisions: {
    id: string
    kind: string
    summary: string
    detail: Record<string, unknown>
    created_at: string
    contact_id: string | null
    contact_name: string | null
  }[]
  moves: {
    id: string
    deal_id: string
    contact_name: string | null
    from_stage: string | null
    to_stage: string
    event: string
    reason: string | null
    created_at: string
    undone_at: string | null
    /** Ainda dá para desfazer: o lead continua na etapa para onde a IA mandou. */
    can_undo: boolean
  }[]
  queue: {
    id: string
    contact_name: string | null
    cadence_name: string | null
    lead_class: LeadClass | null
    step: number
    due_at: string
    state: string
    send_kind: string | null
    reason: string | null
    updated_at: string
  }[]
}

/** POST /api/ai-agent/stage-moves/undo */
export interface UndoMoveRequest {
  id: string
}
export type UndoMoveResponse = { ok: true } | { ok: false; error: string }
