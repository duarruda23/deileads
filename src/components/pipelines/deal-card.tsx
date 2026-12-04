"use client";

import type { Deal, PipelineStage } from "@/types";
import { Calendar, CalendarPlus, Check, X } from "lucide-react";
import { formatCurrency } from "@/lib/currency";
import { formatDate, formatPhone } from "@/lib/format";
import { useTranslations } from "@/hooks/use-translations";
import type { TaskMarker } from "@/lib/tasks/status";
import {
  TaskMarkerChip,
  type MarkerTask,
} from "@/components/tasks/task-marker-chip";
import { IS_VELAR } from "@/lib/brand";
import {
  LeadClassBadge,
  isLeadClass,
} from "@/components/ai-autoatendimento/tab5-lead-class-badge";

interface DealCardProps {
  deal: Deal;
  stage: PipelineStage | null;
  onEdit: (deal: Deal) => void;
  isOverlay?: boolean;
  /** Task marker for this lead; omitted while tasks are loading. */
  marker?: TaskMarker<MarkerTask>;
  /** Opens "Nova tarefa" for this deal. */
  onAddTask?: (deal: Deal) => void;
}

// expected_close_date é só data ("2026-12-04"). new Date() leria como meia-noite UTC e,
// no fuso de Recife, mostraria o dia anterior; ancorar ao meio-dia evita isso.
function formatDateOnly(value: string) {
  return formatDate(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T12:00:00` : value);
}

function initials(name?: string, fallback?: string) {
  const source = (name || fallback || "?").trim();
  if (!source) return "?";
  return source.charAt(0).toUpperCase();
}

export function DealCard({
  deal,
  stage,
  onEdit,
  isOverlay,
  marker,
  onAddTask,
}: DealCardProps) {
  const { t } = useTranslations();
  const contactLabel =
    deal.contact?.name ||
    (deal.contact?.phone ? formatPhone(deal.contact.phone) : "") ||
    t("pipelines.noContact");
  const assigneeLabel = deal.assignee?.full_name || null;
  // Classificação da IA (contacts.ai_class/ai_score, migration 052). O funil só
  // pede essas colunas na Velar; no Deileads elas não vêm.
  const aiContact = deal.contact as
    | { ai_class?: string | null; ai_score?: number | null }
    | undefined;
  const rawAiClass = aiContact?.ai_class;
  const aiClass = IS_VELAR && isLeadClass(rawAiClass) ? rawAiClass : null;

  return (
    <button
      type="button"
      onClick={(e) => {
        // `onClick` still fires after a non-drag tap because the PointerSensor
        // requires 5px movement before it counts as a drag.
        if (isOverlay) return;
        e.stopPropagation();
        onEdit(deal);
      }}
      className={`group relative w-full cursor-pointer rounded-xl border border-slate-700/50 bg-slate-800/70 pl-4 pr-3 py-3 text-left shadow-sm transition-all ${
        isOverlay
          ? "shadow-xl"
          : "hover:-translate-y-0.5 hover:border-slate-600 hover:bg-slate-800 hover:shadow-lg"
      }`}
    >
      {/* 4px left accent bar using stage color */}
      <span
        aria-hidden
        className="absolute left-0 top-0 h-full w-1 rounded-l-xl"
        style={{ backgroundColor: stage?.color ?? "#94a3b8" }}
      />

      <div className="flex items-start justify-between gap-2">
        <h4 className="flex-1 text-sm font-semibold leading-snug text-white break-words">
          {deal.title}
        </h4>
        {deal.status === "won" && (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-semibold text-primary">
            <Check className="h-3 w-3" />
            {t("pipelines.won")}
          </span>
        )}
        {deal.status === "lost" && (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-red-500/15 px-2 py-0.5 text-[10px] font-semibold text-red-400">
            <X className="h-3 w-3" />
            {t("pipelines.lost")}
          </span>
        )}
      </div>

      {/* Contact row */}
      <div className="mt-2 flex items-center gap-2">
        <span className="flex h-5 w-5 items-center justify-center rounded-full bg-slate-700 text-[10px] font-semibold text-slate-200">
          {initials(deal.contact?.name, deal.contact?.phone ?? undefined)}
        </span>
        <span className="min-w-0 flex-1 truncate text-xs text-slate-400">
          {contactLabel}
        </span>
        {aiClass && (
          <LeadClassBadge klass={aiClass} score={aiContact?.ai_score} />
        )}
      </div>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-2">
        <span className="text-sm font-bold text-primary">
          {formatCurrency(deal.value, deal.currency)}
        </span>
        {deal.expected_close_date && (
          <span className="flex items-center gap-1 text-[11px] text-slate-500">
            <Calendar className="h-3 w-3" />
            {formatDateOnly(deal.expected_close_date)}
          </span>
        )}
      </div>

      {(marker || onAddTask || assigneeLabel) && (
        <div className="mt-2 flex items-center gap-1.5">
          <div className="min-w-0 flex-1">
            {marker && <TaskMarkerChip marker={marker} />}
          </div>
          {onAddTask && !isOverlay && (
            // A span, not a <button>: the whole card is already a button
            // and buttons can't nest. Stopping pointerdown keeps a tap
            // here from starting a drag.
            <span
              role="button"
              tabIndex={0}
              title={t("pipelines.newTask")}
              aria-label={t("pipelines.newTask")}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                onAddTask(deal);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  e.stopPropagation();
                  onAddTask(deal);
                }
              }}
              className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-slate-500 hover:bg-slate-700 hover:text-primary"
            >
              <CalendarPlus className="h-3.5 w-3.5" />
            </span>
          )}
          {assigneeLabel && (
            <span
              title={assigneeLabel}
              className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary/15 text-[10px] font-semibold text-primary"
            >
              {initials(assigneeLabel)}
            </span>
          )}
        </div>
      )}
    </button>
  );
}
