// Estrutura do CRM combinada na reunião de 22/12 com o Weverthon: etapa "Teve interesse, mas não agora" no funil de
// atendimento, funil "Base de recorrência" e etiquetas de interesse para os disparos. Puro: diz o que falta e onde
// entra; a rota /api/ai-agent/structure lê o banco e cria. Testado em structure.test.ts.
import { RECURRENCE_PIPELINE, STAGE_NOT_NOW } from './config'

const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim()

/** Etiquetas de interesse (manuais por enquanto), na ordem combinada. */
export const INTEREST_TAGS = [
  'Harmonização',
  'Boca/Preenchimento labial',
  'Botox',
  'Melasma',
  'Qualidade de pele',
  'Skin',
  'Sol Velar',
  'Corporal',
  'Tricologia',
]
export const INTEREST_TAG_COLOR = '#8b5cf6'

/** Etapas iniciais do funil de recorrência (a equipe renomeia à vontade em Funis). */
export const RECURRENCE_STAGES = [
  { name: 'Novo paciente', color: '#16a34a', stage_type: 'open' as const },
  { name: 'Retorno ou manutenção', color: '#0ea5e9', stage_type: 'open' as const },
  { name: 'Reativar', color: '#f59e0b', stage_type: 'open' as const },
]

export const NOT_NOW_COLOR = '#94a3b8'

export interface StructureState {
  /** Funil de atendimento (o padrão da conta) e suas etapas. */
  funnel: { id: string; name: string; stages: { id: string; name: string; position: number; stage_type: string }[] } | null
  pipelines: string[]
  tags: string[]
}

export interface StructurePlan {
  /** Onde a etapa nova entra (null = já existe ou não há funil). */
  notNow: { position: number; shift: { id: string; position: number }[] } | null
  createRecurrencePipeline: boolean
  missingTags: string[]
  done: boolean
}

/**
 * O que falta criar. A etapa "Teve interesse, mas não agora" entra logo antes da primeira etapa de perda (Perdido);
 * sem etapa de perda, vai para o fim. As etapas depois dela andam uma posição.
 */
export function planStructure(s: StructureState): StructurePlan {
  let notNow: StructurePlan['notNow'] = null
  if (s.funnel && !s.funnel.stages.some((x) => fold(x.name) === fold(STAGE_NOT_NOW))) {
    const ordered = [...s.funnel.stages].sort((a, b) => a.position - b.position)
    const lost = ordered.find((x) => x.stage_type === 'lost' || fold(x.name) === 'perdido')
    const position = lost ? lost.position : (ordered.at(-1)?.position ?? -1) + 1
    notNow = { position, shift: ordered.filter((x) => x.position >= position).map((x) => ({ id: x.id, position: x.position + 1 })) }
  }
  const createRecurrencePipeline = !s.pipelines.some((p) => fold(p) === fold(RECURRENCE_PIPELINE))
  const have = new Set(s.tags.map(fold))
  const missingTags = INTEREST_TAGS.filter((t) => !have.has(fold(t)))
  return { notNow, createRecurrencePipeline, missingTags, done: !notNow && !createRecurrencePipeline && missingTags.length === 0 }
}
