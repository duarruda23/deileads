"use client";

import { memo, useMemo, useState } from "react";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  useDroppable,
  useDraggable,
  closestCorners,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import type { Deal, PipelineStage } from "@/types";
import { DealCard } from "./deal-card";
import type { TaskMarker } from "@/lib/tasks/status";
import type { MarkerTask } from "@/components/tasks/task-marker-chip";
import { GatedButton } from "@/components/ui/gated-button";
import { Plus } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { useCan } from "@/hooks/use-can";
import { formatCurrency } from "@/lib/currency";
import { formatNumber } from "@/lib/format";
import { useTranslations } from "@/hooks/use-translations";

/** Cards renderizados por coluna antes do "Mostrar mais". */
const CARDS_PER_PAGE = 40;

interface PipelineBoardProps {
  stages: PipelineStage[];
  deals: Deal[];
  onDealMoved: (dealId: string, newStageId: string) => void;
  onAddDeal: (stageId: string) => void;
  onEditDeal: (deal: Deal) => void;
  /** deal id → task marker. Omitted entries render no marker. */
  taskMarkers?: Record<string, TaskMarker<MarkerTask>>;
  onAddTask?: (deal: Deal) => void;
}

export function PipelineBoard({
  stages,
  deals,
  onDealMoved,
  onAddDeal,
  onEditDeal,
  taskMarkers,
  onAddTask,
}: PipelineBoardProps) {
  const { defaultCurrency } = useAuth();
  // Same capability the top-bar "Add Deal" button gates on — the
  // per-column "+" is a second entry point into deal creation and
  // must fail the same way (disabled + tooltip) instead of quietly
  // opening a form a viewer can't actually submit.
  const canCreateDeals = useCan("send-messages");
  const [activeDealId, setActiveDealId] = useState<string | null>(null);

  const sortedStages = useMemo(
    () => [...stages].sort((a, b) => a.position - b.position),
    [stages],
  );

  const dealsByStage = useMemo(() => {
    const map = new Map<string, Deal[]>();
    for (const stage of sortedStages) map.set(stage.id, []);
    for (const deal of deals) {
      const bucket = map.get(deal.stage_id);
      if (bucket) bucket.push(deal);
    }
    return map;
  }, [sortedStages, deals]);

  const sensors = useSensors(
    // 5px activation distance avoids clicks being interpreted as drags.
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    // Keyboard drag support: focus a card, Space to pick up, arrows to move,
    // Space to drop, Escape to cancel.
    useSensor(KeyboardSensor),
  );

  const activeDeal = activeDealId
    ? deals.find((d) => d.id === activeDealId) ?? null
    : null;

  function handleDragStart(event: DragStartEvent) {
    setActiveDealId(String(event.active.id));
  }

  function handleDragEnd(event: DragEndEvent) {
    setActiveDealId(null);
    const { active, over } = event;
    if (!over) return;
    const dealId = String(active.id);
    const targetStageId = String(over.id);

    const deal = deals.find((d) => d.id === dealId);
    if (!deal || deal.stage_id === targetStageId) return;
    if (!sortedStages.some((s) => s.id === targetStageId)) return;

    onDealMoved(dealId, targetStageId);
  }

  function handleDragCancel() {
    setActiveDealId(null);
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCorners}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
      onDragCancel={handleDragCancel}
    >
      {/* snap-x + snap-mandatory on mobile so swipes land the next
          stage cleanly at the viewport edge instead of mid-column.
          Disabled on lg+ where snapping would interfere with the
          natural layout. The board can still overflow horizontally on
          lg+ once a pipeline has many stages (columns keep a 260px
          min-width), so a thin scrollbar stays visible on desktop. */}
      <div className="pipeline-scroll flex snap-x snap-mandatory gap-3 overflow-x-auto pb-4 lg:snap-none">
        {sortedStages.map((stage) => {
          const stageDeals = dealsByStage.get(stage.id) ?? [];
          const totalValue = stageDeals.reduce(
            (s, d) => s + Number(d.value || 0),
            0,
          );
          return (
            <StageColumn
              key={stage.id}
              stage={stage}
              deals={stageDeals}
              totalValue={totalValue}
              currency={defaultCurrency}
              canAddDeal={canCreateDeals}
              onAddDeal={onAddDeal}
              onEditDeal={onEditDeal}
              taskMarkers={taskMarkers}
              onAddTask={onAddTask}
            />
          );
        })}
      </div>

      <DragOverlay
        dropAnimation={{
          duration: 200,
          easing: "cubic-bezier(0.2, 0, 0, 1)",
        }}
      >
        {activeDeal ? (
          <div className="opacity-90">
            <DealCard
              deal={activeDeal}
              stage={
                sortedStages.find((s) => s.id === activeDeal.stage_id) ?? null
              }
              onEdit={() => {}}
              marker={taskMarkers?.[activeDeal.id]}
              isOverlay
            />
          </div>
        ) : null}
      </DragOverlay>

      <style jsx>{`
        .pipeline-scroll {
          scroll-behavior: smooth;
        }
        /* On touch devices the peek/snap layout already signals there's
           more to swipe, so the scrollbar is hidden for a clean look.
           On desktop (mouse) the board can overflow with many stages
           and there is no peek hint, so keep a thin, themed scrollbar
           visible to make the overflow discoverable and usable. */
        @media (hover: none), (pointer: coarse) {
          .pipeline-scroll::-webkit-scrollbar {
            height: 0;
            display: none;
          }
          .pipeline-scroll {
            scrollbar-width: none;
          }
        }
        @media (hover: hover) and (pointer: fine) {
          .pipeline-scroll {
            scrollbar-width: thin;
            scrollbar-color: rgb(51 65 85) transparent;
          }
          .pipeline-scroll::-webkit-scrollbar {
            height: 8px;
          }
          .pipeline-scroll::-webkit-scrollbar-track {
            background: transparent;
          }
          .pipeline-scroll::-webkit-scrollbar-thumb {
            background-color: rgb(51 65 85);
            border-radius: 9999px;
          }
          .pipeline-scroll::-webkit-scrollbar-thumb:hover {
            background-color: rgb(71 85 105);
          }
        }
      `}</style>
    </DndContext>
  );
}

function StageColumn({
  stage,
  deals,
  totalValue,
  currency,
  canAddDeal,
  onAddDeal,
  onEditDeal,
  taskMarkers,
  onAddTask,
}: {
  stage: PipelineStage;
  deals: Deal[];
  totalValue: number;
  currency: string;
  canAddDeal: boolean;
  onAddDeal: (stageId: string) => void;
  onEditDeal: (deal: Deal) => void;
  taskMarkers?: Record<string, TaskMarker<MarkerTask>>;
  onAddTask?: (deal: Deal) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: stage.id });
  const { t } = useTranslations();
  // Colunas como "Entrada Geral" acumulam milhares de leads. Renderizar
  // todos os cards (cada um um item arrastável) trava a tela, então
  // mostramos um pedaço e liberamos mais sob demanda. Totais e contagem
  // do cabeçalho continuam considerando todos os leads da coluna.
  const [visibleCount, setVisibleCount] = useState(CARDS_PER_PAGE);
  const visibleDeals =
    deals.length > visibleCount ? deals.slice(0, visibleCount) : deals;
  const hiddenCount = deals.length - visibleDeals.length;

  return (
    // On mobile each column is `w-[85vw]` (with a reasonable min/max)
    // so the next column's edge peeks in — a "there's more here" hint.
    // snap-start lands each column cleanly when swiping. On lg+ we
    // restore the flex-1 share-the-row behavior. The droppable ref is
    // on the inner messages region below — intentionally NOT here, so
    // a drag over the column header doesn't highlight the whole column.
    <div className="flex w-[85vw] min-w-[260px] max-w-[320px] shrink-0 snap-start flex-col rounded-xl border border-slate-800 bg-slate-900/60 p-4 lg:w-auto lg:max-w-none lg:flex-1 lg:basis-[260px] lg:shrink lg:snap-none">
      {/* 3px colored top border — sits above the column's padding */}
      <div
        className="-mx-4 -mt-4 h-[3px] rounded-t-xl"
        style={{ backgroundColor: stage.color }}
      />
      <div className="flex items-center justify-between gap-2 pt-3">
        <h3 className="truncate text-sm font-semibold text-white">
          {stage.name}
        </h3>
        <span className="shrink-0 rounded-full bg-slate-800 px-2 py-0.5 text-[11px] font-medium text-slate-300">
          {formatNumber(deals.length)}
        </span>
      </div>
      <p className="text-xs text-slate-400">
        {formatCurrency(totalValue, currency)}
      </p>

      <div
        ref={setNodeRef}
        className={`mt-3 flex flex-1 flex-col gap-2 rounded-lg transition-all ${
          isOver
            ? "bg-primary/5 outline outline-2 outline-dashed outline-primary outline-offset-2"
            : ""
        }`}
      >
        {deals.length === 0 ? (
          <div className="flex flex-1 items-center justify-center rounded-lg border-2 border-dashed border-slate-700 py-10 text-xs text-slate-500">
            {t("pipelines.dropHere")}
          </div>
        ) : (
          <>
            {visibleDeals.map((deal) => (
              <DraggableDealCard
                key={deal.id}
                deal={deal}
                stage={stage}
                onEdit={onEditDeal}
                marker={taskMarkers?.[deal.id]}
                onAddTask={onAddTask}
              />
            ))}
            {hiddenCount > 0 && (
              <button
                type="button"
                onClick={() => setVisibleCount((c) => c + CARDS_PER_PAGE)}
                className="rounded-lg border border-dashed border-slate-700 py-2 text-xs text-slate-400 hover:border-slate-600 hover:bg-slate-800 hover:text-white"
              >
                {t("pipelines.showMore", { n: formatNumber(hiddenCount) })}
              </button>
            )}
          </>
        )}
      </div>

      <GatedButton
        variant="ghost"
        size="sm"
        canAct={canAddDeal}
        gateReason={t("pipelines.gateCreateDeals")}
        onClick={() => onAddDeal(stage.id)}
        className="mt-3 w-full justify-start border border-dashed border-slate-700 bg-transparent text-slate-400 hover:border-slate-600 hover:bg-slate-800 hover:text-white"
      >
        <Plus className="mr-1 h-3 w-3" />
        {t("pipelines.addDeal")}
      </GatedButton>
    </div>
  );
}

const DraggableDealCard = memo(function DraggableDealCard({
  deal,
  stage,
  onEdit,
  marker,
  onAddTask,
}: {
  deal: Deal;
  stage: PipelineStage;
  onEdit: (deal: Deal) => void;
  marker?: TaskMarker<MarkerTask>;
  onAddTask?: (deal: Deal) => void;
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: deal.id,
  });

  return (
    <div
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      style={{ opacity: isDragging ? 0.3 : 1, touchAction: "none" }}
    >
      <DealCard
        deal={deal}
        stage={stage}
        onEdit={onEdit}
        marker={marker}
        onAddTask={onAddTask}
      />
    </div>
  );
}, areCardPropsEqual);

function areCardPropsEqual(
  a: { deal: Deal; stage: PipelineStage; onEdit: unknown; onAddTask?: unknown; marker?: TaskMarker<MarkerTask> },
  b: typeof a,
) {
  // O marker é recriado a cada atualização de negócios; comparamos o
  // conteúdo pra um card só renderizar de novo quando algo mudou nele.
  const ma = a.marker;
  const mb = b.marker;
  const sameMarker =
    ma === mb ||
    (!!ma &&
      !!mb &&
      ma.state === mb.state &&
      ma.openCount === mb.openCount &&
      ma.task?.id === mb.task?.id &&
      ma.task?.due_at === mb.task?.due_at);
  return (
    a.deal === b.deal &&
    a.stage === b.stage &&
    a.onEdit === b.onEdit &&
    a.onAddTask === b.onAddTask &&
    sameMarker
  );
}
