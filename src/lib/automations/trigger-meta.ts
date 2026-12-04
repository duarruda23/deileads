import type { AutomationStepType, AutomationTriggerType } from '@/types'
import { tStatic } from '@/lib/i18n/t'
import type { DictKey } from '@/lib/i18n/dictionaries'
import { formatDate } from '@/lib/format'

export interface TriggerMeta {
  label: string
  /** Tailwind classes for the Badge pill on the list row. */
  pillClass: string
}

export const TRIGGER_META: Record<AutomationTriggerType, TriggerMeta> = {
  new_message_received: {
    get label() {
      return tStatic('automations.trigger.new_message_received')
    },
    pillClass: 'border-blue-500/30 bg-blue-500/10 text-blue-300',
  },
  first_inbound_message: {
    get label() {
      return tStatic('automations.trigger.first_inbound_message')
    },
    pillClass: 'border-teal-500/30 bg-teal-500/10 text-teal-300',
  },
  keyword_match: {
    get label() {
      return tStatic('automations.trigger.keyword_match')
    },
    pillClass: 'border-purple-500/30 bg-purple-500/10 text-purple-300',
  },
  new_contact_created: {
    get label() {
      return tStatic('automations.trigger.new_contact_created')
    },
    pillClass: 'border-primary/30 bg-primary/10 text-primary',
  },
  conversation_assigned: {
    get label() {
      return tStatic('automations.trigger.conversation_assigned')
    },
    pillClass: 'border-cyan-500/30 bg-cyan-500/10 text-cyan-300',
  },
  tag_added: {
    get label() {
      return tStatic('automations.trigger.tag_added')
    },
    pillClass: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
  },
  time_based: {
    get label() {
      return tStatic('automations.trigger.time_based')
    },
    pillClass: 'border-slate-500/30 bg-slate-500/10 text-slate-300',
  },
  deal_stage_changed: {
    get label() {
      return tStatic('automations.trigger.deal_stage_changed')
    },
    pillClass: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
  },
}

export function triggerMeta(t: AutomationTriggerType | string): TriggerMeta {
  return (
    TRIGGER_META[t as AutomationTriggerType] ?? {
      label: t,
      pillClass: 'border-slate-500/30 bg-slate-500/10 text-slate-300',
    }
  )
}

export function formatRelative(iso: string | null | undefined): string {
  if (!iso) return tStatic('automations.rel.never')
  const then = new Date(iso).getTime()
  if (Number.isNaN(then)) return tStatic('automations.rel.never')
  const diffSec = Math.round((Date.now() - then) / 1000)
  if (diffSec < 60) return tStatic('automations.rel.justNow')
  if (diffSec < 3600) return tStatic('automations.rel.minutes', { n: Math.floor(diffSec / 60) })
  if (diffSec < 86400) return tStatic('automations.rel.hours', { n: Math.floor(diffSec / 3600) })
  if (diffSec < 2_592_000) return tStatic('automations.rel.days', { n: Math.floor(diffSec / 86400) })
  return formatDate(iso)
}

/** Rótulo exibido de um tipo de passo (ação) da automação. */
export function stepTypeLabel(type: AutomationStepType | string): string {
  const key = `automations.step.${type}` as DictKey
  const label = tStatic(key)
  return label === key ? type : label
}

/** Rótulo exibido do status de uma execução (log) ou de um passo. */
export function logStatusLabel(status: string): string {
  const key = `automations.logs.status.${status}` as DictKey
  const label = tStatic(key)
  return label === key ? status : label
}
