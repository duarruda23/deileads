// Selo da classificação que a IA deu ao lead (contacts.ai_class / ai_score, migration 052).
// Usado no card do funil e na lista de contatos (só na instalação da Velar).
import { LEAD_CLASSES, LEAD_CLASS_LABELS, type LeadClass } from '@/lib/ai-agent/config'
import { cn } from '@/lib/utils'

const CLASS_STYLE: Record<LeadClass, string> = {
  // Sem slate/x-300/x-400: o tema da Velar remapeia essas escalas (globals.css).
  quente: 'border-orange-200 bg-orange-50 text-orange-800',
  morno: 'border-yellow-200 bg-yellow-50 text-yellow-800',
  frio: 'border-sky-100 bg-sky-50 text-sky-900/70',
  desqualificado: 'border-zinc-200 bg-zinc-100 text-zinc-500 line-through',
}

export function isLeadClass(v: unknown): v is LeadClass {
  return typeof v === 'string' && (LEAD_CLASSES as string[]).includes(v)
}

export function LeadClassBadge({
  klass,
  score,
  label,
  pointsLabel = 'pts',
  className,
}: {
  klass: LeadClass
  score?: number | null
  /** Texto da classificação (padrão: rótulo em português). */
  label?: string
  pointsLabel?: string
  className?: string
}) {
  const text = label ?? LEAD_CLASS_LABELS[klass]
  const hasScore = typeof score === 'number' && Number.isFinite(score)
  return (
    <span
      className={cn(
        'inline-flex h-5 shrink-0 items-center whitespace-nowrap rounded-full border px-1.5 text-[10px] font-medium leading-none',
        CLASS_STYLE[klass],
        className,
      )}
      title={hasScore ? `${text} · ${score} ${pointsLabel}` : text}
    >
      {text}
      {hasScore && ` · ${score} ${pointsLabel}`}
    </span>
  )
}
