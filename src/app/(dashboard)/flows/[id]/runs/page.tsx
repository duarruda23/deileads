"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import {
  ArrowLeft,
  Loader2,
  CircleCheck,
  CircleAlert,
  Clock,
  UserPlus,
  PlayCircle,
  PauseCircle,
  ChevronDown,
  ChevronRight,
} from "lucide-react";
import { toast } from "sonner";
import { format, formatDistanceToNow } from "date-fns";

import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { useTranslations } from "@/hooks/use-translations";
import { useDocumentTitle } from "@/hooks/use-document-title";
import {
  DATE_FNS_LOCALE,
  formatDateTime,
  formatNumber,
  formatPhone,
} from "@/lib/format";
import type { DictKey } from "@/lib/i18n/dictionaries";

/**
 * Run history viewer.
 *
 * Lists the 50 most recent runs for a flow, newest first. Each row
 * collapses to a one-liner (contact + status + time); expanding shows
 * the full `flow_run_events` timeline for that run — useful for
 * debugging "why didn't my flow advance?" by surfacing the engine's
 * own log.
 */

interface RunRow {
  id: string;
  status:
    | "active"
    | "completed"
    | "handed_off"
    | "timed_out"
    | "paused_by_agent"
    | "failed";
  current_node_key: string | null;
  started_at: string;
  last_advanced_at: string;
  ended_at: string | null;
  end_reason: string | null;
  vars: Record<string, unknown>;
  reprompt_count: number;
  contact: { id: string; name: string | null; phone: string } | null;
}

interface EventRow {
  flow_run_id: string;
  event_type: string;
  node_key: string | null;
  payload: Record<string, unknown>;
  created_at: string;
}

const STATUS_META: Record<
  RunRow["status"],
  { labelKey: DictKey; classes: string; icon: typeof Clock }
> = {
  active: {
    labelKey: "flows.runs.status.active",
    classes: "border-emerald-600/40 bg-emerald-500/10 text-emerald-300",
    icon: PlayCircle,
  },
  completed: {
    labelKey: "flows.runs.status.completed",
    classes: "border-slate-700 bg-slate-800 text-slate-300",
    icon: CircleCheck,
  },
  handed_off: {
    labelKey: "flows.runs.status.handed_off",
    classes: "border-amber-600/40 bg-amber-500/10 text-amber-300",
    icon: UserPlus,
  },
  timed_out: {
    labelKey: "flows.runs.status.timed_out",
    classes: "border-slate-700 bg-slate-800/60 text-slate-400",
    icon: Clock,
  },
  paused_by_agent: {
    labelKey: "flows.runs.status.paused_by_agent",
    classes: "border-slate-700 bg-slate-800 text-slate-300",
    icon: PauseCircle,
  },
  failed: {
    labelKey: "flows.runs.status.failed",
    classes: "border-red-600/40 bg-red-500/10 text-red-300",
    icon: CircleAlert,
  },
};

export default function FlowRunsPage() {
  const { t } = useTranslations();
  useDocumentTitle(t("flows.runs.title"));
  const router = useRouter();
  const params = useParams<{ id: string }>();

  const [flow, setFlow] = useState<{ id: string; name: string } | null>(null);
  const [runs, setRuns] = useState<RunRow[]>([]);
  const [events, setEvents] = useState<EventRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    if (!params.id) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/flows/${params.id}/runs`);
        if (res.status === 404) {
          if (!cancelled) setNotFound(true);
          return;
        }
        if (!res.ok) throw new Error(`Failed: ${res.status}`);
        const json = (await res.json()) as {
          flow: { id: string; name: string };
          runs: RunRow[];
          events: EventRow[];
        };
        if (!cancelled) {
          setFlow(json.flow);
          setRuns(json.runs ?? []);
          setEvents(json.events ?? []);
        }
      } catch (err) {
        if (!cancelled) {
          console.error(err);
          toast.error(t("flows.runs.loadError"));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- t só muda com o idioma
  }, [params.id]);

  function toggle(runId: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(runId)) next.delete(runId);
      else next.add(runId);
      return next;
    });
  }

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-slate-500" />
      </div>
    );
  }
  if (notFound || !flow) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3">
        <p className="text-sm text-slate-400">{t("flows.notFound")}</p>
        <button
          type="button"
          onClick={() => router.push("/flows")}
          className="text-sm text-primary hover:opacity-80"
        >
          {t("flows.backToFlows")}
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl p-4 sm:p-6">
      <button
        type="button"
        onClick={() => router.push(`/flows/${flow.id}`)}
        className="mb-2 inline-flex max-w-full items-center gap-1 text-xs text-slate-500 hover:text-slate-300"
      >
        <ArrowLeft className="h-3 w-3 shrink-0" />
        <span className="truncate">{flow.name}</span>
      </button>
      <h1 className="text-xl font-semibold text-white">{t("flows.runs.title")}</h1>
      <p className="mt-1 text-sm text-slate-400">
        {t("flows.runs.subtitle")}
      </p>

      {runs.length === 0 ? (
        <div className="mt-6 rounded-lg border border-dashed border-slate-700 bg-slate-900/50 px-6 py-12 text-center text-sm text-slate-400">
          {t("flows.runs.empty")}
        </div>
      ) : (
        <div className="mt-6 flex flex-col gap-2">
          {runs.map((run) => (
            <RunCard
              key={run.id}
              run={run}
              events={events.filter((e) => e.flow_run_id === run.id)}
              expanded={expanded.has(run.id)}
              onToggle={() => toggle(run.id)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function RunCard({
  run,
  events,
  expanded,
  onToggle,
}: {
  run: RunRow;
  events: EventRow[];
  expanded: boolean;
  onToggle: () => void;
}) {
  const { t } = useTranslations();
  const meta = STATUS_META[run.status];
  const StatusIcon = meta.icon;
  const contactLabel =
    run.contact?.name?.trim() ||
    (run.contact?.phone ? formatPhone(run.contact.phone) : "") ||
    t("flows.runs.unknownContact");
  const duration = run.ended_at
    ? formatDistanceToNow(new Date(run.ended_at), {
        addSuffix: false,
        locale: DATE_FNS_LOCALE,
      })
    : null;
  return (
    <div className="rounded-lg border border-slate-800 bg-slate-900">
      <button
        type="button"
        onClick={onToggle}
        className="flex w-full items-center gap-3 px-4 py-3 text-left"
      >
        {expanded ? (
          <ChevronDown className="h-4 w-4 shrink-0 text-slate-500" />
        ) : (
          <ChevronRight className="h-4 w-4 shrink-0 text-slate-500" />
        )}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="truncate text-sm font-medium text-white">
              {contactLabel}
            </span>
            <Badge variant="outline" className={cn("gap-1", meta.classes)}>
              <StatusIcon className="h-3 w-3" />
              {t(meta.labelKey)}
            </Badge>
            {run.status === "active" && run.current_node_key && (
              <code className="max-w-full truncate rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-400">
                {t("flows.runs.at", { key: run.current_node_key })}
              </code>
            )}
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
            <span>{t("flows.runs.started", { date: formatDateTime(run.started_at) })}</span>
            {run.reprompt_count > 0 && (
              <span>{t("flows.runs.reprompts", { n: formatNumber(run.reprompt_count) })}</span>
            )}
            {duration && <span>{t("flows.runs.ranFor", { duration })}</span>}
          </div>
        </div>
      </button>
      {expanded && (
        <div className="border-t border-slate-800 px-4 py-3">
          {Object.keys(run.vars).length > 0 && (
            <details className="mb-3">
              <summary className="cursor-pointer text-xs text-slate-400">
                {t("flows.runs.vars", { n: formatNumber(Object.keys(run.vars).length) })}
              </summary>
              <pre className="mt-2 overflow-x-auto rounded-md bg-slate-950 p-2 text-[11px] text-slate-300">
                {JSON.stringify(run.vars, null, 2)}
              </pre>
            </details>
          )}
          <div className="flex flex-col gap-1">
            {events.length === 0 ? (
              <p className="text-xs text-slate-500">
                {t("flows.runs.noEvents")}
              </p>
            ) : (
              events.map((ev, ix) => <EventLine key={ix} ev={ev} />)
            )}
          </div>
        </div>
      )}
    </div>
  );
}

const EVENT_COLOR: Record<string, string> = {
  started: "text-emerald-300",
  node_entered: "text-slate-300",
  message_sent: "text-sky-300",
  reply_received: "text-primary",
  fallback_fired: "text-amber-300",
  handoff: "text-amber-300",
  timeout: "text-slate-500",
  error: "text-red-300",
  completed: "text-emerald-300",
};

const EVENT_LABEL_KEYS: Record<string, DictKey> = {
  started: "flows.runs.event.started",
  node_entered: "flows.runs.event.node_entered",
  message_sent: "flows.runs.event.message_sent",
  reply_received: "flows.runs.event.reply_received",
  fallback_fired: "flows.runs.event.fallback_fired",
  handoff: "flows.runs.event.handoff",
  timeout: "flows.runs.event.timeout",
  error: "flows.runs.event.error",
  completed: "flows.runs.event.completed",
};

function EventLine({ ev }: { ev: EventRow }) {
  const { t } = useTranslations();
  const cls = EVENT_COLOR[ev.event_type] ?? "text-slate-400";
  const labelKey = EVENT_LABEL_KEYS[ev.event_type];
  return (
    <div className="flex flex-wrap items-start gap-x-2 gap-y-0.5 rounded-md px-2 py-1 text-xs sm:flex-nowrap">
      <span className="w-14 shrink-0 text-[10px] text-slate-500 sm:w-32">
        {format(new Date(ev.created_at), "HH:mm:ss")}
      </span>
      <span className={cn("w-32 shrink-0 font-mono text-[10px]", cls)}>
        {labelKey ? t(labelKey) : ev.event_type}
      </span>
      {ev.node_key && (
        <code className="shrink-0 rounded bg-slate-800 px-1 py-0.5 text-[10px] text-slate-400">
          {ev.node_key}
        </code>
      )}
      {Object.keys(ev.payload).length > 0 && (
        <span className="min-w-0 truncate text-[10px] text-slate-500">
          {summarizePayload(ev.payload)}
        </span>
      )}
    </div>
  );
}

function summarizePayload(payload: Record<string, unknown>): string {
  // Show the keys that matter most to a human debugger; full JSON is
  // available via the "Captured vars" details panel for the run.
  const keys = ["reply_id", "captured_key", "reason", "advancing_to"];
  for (const k of keys) {
    if (k in payload && payload[k] !== null && payload[k] !== undefined) {
      return `${k}=${String(payload[k]).slice(0, 80)}`;
    }
  }
  return "";
}
