// Base de recorrência da Velar (reunião de 22/12): quando a equipe marca "Fechou", o paciente ganha um card no
// funil "Base de recorrência" e a IA deixa de atender. O card original fica em "Fechou" para o resultado de vendas
// não mudar. Puro: a rota /api/pipelines/recurrence busca os dados e grava. Testado em recurrence.test.ts.
import type { Recurrence } from '@/lib/ai-agent/config'

const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim()

export type RecurrenceDecision =
  | { create: true; stageId: string; stageName: string }
  | { create: false; reason: string; notify: boolean }

export function decideRecurrence(p: {
  cfg: Recurrence
  /** Etapa e funil para onde o card acabou de ir. */
  stage: string | null
  pipeline: string | null
  /** Funil de destino (null se não existe na conta). */
  target: { id: string; stages: { id: string; name: string; position: number }[] } | null
  /** O contato já tem card aberto no funil de destino. */
  alreadyThere: boolean
}): RecurrenceDecision {
  if (!p.cfg.enabled) return { create: false, reason: 'recorrência desligada', notify: false }
  if (!p.stage || fold(p.stage) !== fold(p.cfg.trigger_stage)) return { create: false, reason: 'outra etapa', notify: false }
  if (p.pipeline && fold(p.pipeline) === fold(p.cfg.pipeline)) return { create: false, reason: 'o card já está no funil de recorrência', notify: false }
  if (!p.target) return { create: false, reason: `O funil "${p.cfg.pipeline}" ainda não existe. Crie em IA de autoatendimento > Status ou em Funis.`, notify: true }
  if (p.alreadyThere) return { create: false, reason: `O paciente já tem um card em "${p.cfg.pipeline}".`, notify: true }
  const stages = [...p.target.stages].sort((a, b) => a.position - b.position)
  const dest = p.cfg.stage ? stages.find((s) => fold(s.name) === fold(p.cfg.stage)) : stages[0]
  if (!dest) {
    return {
      create: false,
      reason: p.cfg.stage ? `A etapa "${p.cfg.stage}" não existe no funil "${p.cfg.pipeline}".` : `O funil "${p.cfg.pipeline}" não tem etapas.`,
      notify: true,
    }
  }
  return { create: true, stageId: dest.id, stageName: dest.name }
}
