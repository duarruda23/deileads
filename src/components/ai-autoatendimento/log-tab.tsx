"use client";

// Aba "Registro": o que a IA fez com cada lead (respostas, pontos, etapa, follow-up, passagem para uma pessoa),
// as mudanças de etapa feitas por ela (com "Desfazer") e a fila de follow-up. Atualiza a cada 10 segundos.

import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowRight, Loader2, RefreshCw, Search, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { LogResponse, UndoMoveRequest, UndoMoveResponse } from "@/lib/ai-agent/api-types";
import { formatDateTime, formatRelativeDay, formatTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { FieldSection, FieldSelect } from "./field-ui";
import { LeadClassBadge, isLeadClass } from "./tab5-lead-class-badge";

const REFRESH_MS = 10_000;

const KIND_LABELS: Record<string, string> = {
  reply: "Resposta enviada",
  draft: "Rascunho para a equipe",
  qualify: "Pontos e classificação",
  stage: "Mudança de etapa",
  followup_scheduled: "Follow-up agendado",
  followup_sent: "Follow-up enviado",
  followup_skipped: "Follow-up pulado",
  handoff: "Passou para uma pessoa",
  opt_out: "Pediu para sair",
  out_of_hours: "Fora do horário",
  error: "Erro",
};
const kindLabel = (k: string) => KIND_LABELS[k] ?? k;

const QUEUE_STATE_LABELS: Record<string, string> = {
  pending: "Agendado",
  sending: "Enviando",
  sent: "Enviado",
  skipped: "Pulado",
  waiting_template: "Parado: falta modelo aprovado",
  canceled: "Cancelado",
  failed: "Falhou",
};

const EVENT_LABELS: Record<string, string> = {
  primeira_resposta: "primeira resposta da IA",
  qualificado: "qualificação completa",
  preferencia_agenda: "paciente informou dia e turno",
  desqualificado: "lead desqualificado",
  followup_encerrado: "follow-up encerrado sem resposta",
};

const when = (iso: string) => `${formatRelativeDay(iso)}, ${formatTime(iso)}`;

/** Alguns detalhes úteis da decisão, se vierem no registro. */
function detailLines(detail: Record<string, unknown>): string[] {
  const out: string[] = [];
  const s = (k: string) => (typeof detail[k] === "string" && (detail[k] as string).trim() ? (detail[k] as string) : null);
  const n = (k: string) => (typeof detail[k] === "number" ? (detail[k] as number) : null);
  if (n("score") !== null) out.push(`${n("score")} pontos`);
  if (s("label")) out.push(`Motivo: ${s("label")}`);
  if (s("reason")) out.push(`Motivo: ${s("reason")}`);
  if (s("note")) out.push(`Nota: ${s("note")}`);
  const to = s("to_stage") ?? s("to");
  if (to) out.push(`Etapa: ${to}`);
  if (s("cadence")) out.push(`Cadência: ${s("cadence")}`);
  const due = s("due_at") ?? s("dueAt");
  if (due && !Number.isNaN(Date.parse(due))) out.push(`Para: ${formatDateTime(due)}`);
  return out;
}

export function LogTab() {
  const [data, setData] = useState<LogResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/ai-agent/log?limit=100", { cache: "no-store" });
      const json = (await res.json().catch(() => null)) as (LogResponse & { error?: string }) | null;
      if (!res.ok || !json || !Array.isArray(json.decisions)) {
        setError(json?.error || "Não foi possível carregar o registro.");
        return;
      }
      setData(json);
      setError(null);
      setUpdatedAt(new Date());
    } catch {
      setError("Sem conexão com o servidor.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const t = setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, REFRESH_MS);
    return () => clearInterval(t);
  }, [load]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
        <span>{updatedAt ? `Atualiza sozinho a cada 10 segundos. Última vez: ${formatTime(updatedAt)}.` : "Carregando..."}</span>
        <Button type="button" variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />} Atualizar
        </Button>
      </div>
      {error && <div className="rounded-md border border-amber-500/40 bg-amber-50 px-3 py-2 text-sm text-amber-900">{error}</div>}

      <Decisions decisions={data?.decisions ?? null} />
      <Moves moves={data?.moves ?? null} onChanged={load} />
      <Queue queue={data?.queue ?? null} />
    </div>
  );
}

// ---------- (a) Decisões por lead ----------

function Decisions({ decisions }: { decisions: LogResponse["decisions"] | null }) {
  const [kind, setKind] = useState("");
  const [query, setQuery] = useState("");

  const kinds = useMemo(() => Array.from(new Set((decisions ?? []).map((d) => d.kind))), [decisions]);

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = (decisions ?? []).filter((d) => (!kind || d.kind === kind) && (!q || (d.contact_name ?? "").toLowerCase().includes(q)));
    const map = new Map<string, { name: string; items: LogResponse["decisions"] }>();
    for (const d of list) {
      const key = d.contact_id ?? `sem-${d.contact_name ?? ""}`;
      const g = map.get(key) ?? { name: d.contact_name || "Lead sem nome", items: [] };
      g.items.push(d);
      map.set(key, g);
    }
    return Array.from(map.values());
  }, [decisions, kind, query]);

  return (
    <FieldSection title="Decisões da IA por lead" description="O que a IA respondeu, quantos pontos deu, se mudou a etapa, se agendou follow-up e quando passou para uma pessoa.">
      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search className="absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar pelo nome do lead" className="pl-8" aria-label="Buscar pelo nome do lead" />
        </div>
        <FieldSelect
          aria-label="Tipo de decisão"
          className="sm:w-60"
          value={kind}
          onChange={setKind}
          options={[{ value: "", label: "Todos os tipos" }, ...kinds.map((k) => ({ value: k, label: kindLabel(k) }))]}
        />
      </div>
      {decisions === null ? (
        <p className="text-sm text-muted-foreground">Carregando...</p>
      ) : groups.length === 0 ? (
        <p className="text-sm text-muted-foreground">{decisions.length ? "Nada encontrado com esse filtro." : "A IA ainda não tomou nenhuma decisão."}</p>
      ) : (
        <div className="space-y-3">
          {groups.map((g, gi) => (
            <div key={gi} className="rounded-lg border">
              <div className="border-b bg-muted/40 px-3 py-2 text-sm font-medium break-words">{g.name}</div>
              <ul className="divide-y">
                {g.items.map((d) => {
                  const klass = d.detail?.klass ?? d.detail?.class;
                  const extra = detailLines(d.detail ?? {});
                  return (
                    <li key={d.id} className="space-y-1 px-3 py-2 text-sm">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-medium", d.kind === "error" ? "bg-red-100 text-red-800" : "bg-muted")}>{kindLabel(d.kind)}</span>
                        {isLeadClass(klass) && <LeadClassBadge klass={klass} />}
                        <span className="ml-auto text-xs text-muted-foreground">{when(d.created_at)}</span>
                      </div>
                      <p className="whitespace-pre-wrap break-words">{d.summary}</p>
                      {extra.length > 0 && <p className="text-xs text-muted-foreground">{extra.join(" · ")}</p>}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      )}
    </FieldSection>
  );
}

// ---------- (b) Mudanças de etapa ----------

function Moves({ moves, onChanged }: { moves: LogResponse["moves"] | null; onChanged: () => Promise<void> }) {
  const [asking, setAsking] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [done, setDone] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState<Record<string, string>>({});

  async function undo(id: string) {
    setBusy(id);
    setFailed((f) => ({ ...f, [id]: "" }));
    try {
      const body: UndoMoveRequest = { id };
      const res = await fetch("/api/ai-agent/stage-moves/undo", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const json = (await res.json().catch(() => null)) as UndoMoveResponse | null;
      if (!res.ok || !json || !json.ok) {
        setFailed((f) => ({ ...f, [id]: (json && !json.ok && json.error) || "Não foi possível desfazer." }));
        return;
      }
      setDone((d) => ({ ...d, [id]: "Desfeito. O lead voltou para a etapa anterior e a IA não mexe mais nele." }));
      setAsking(null);
      await onChanged();
    } catch {
      setFailed((f) => ({ ...f, [id]: "Sem conexão com o servidor." }));
    } finally {
      setBusy(null);
    }
  }

  return (
    <FieldSection title="Mudanças de etapa feitas pela IA" description="Desfazer devolve o lead para a etapa anterior. Depois disso a IA não mexe mais nesse lead.">
      {moves === null ? (
        <p className="text-sm text-muted-foreground">Carregando...</p>
      ) : moves.length === 0 ? (
        <p className="text-sm text-muted-foreground">A IA ainda não mudou nenhum lead de etapa.</p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {moves.map((m) => (
            <li key={m.id} className="space-y-1.5 px-3 py-2 text-sm">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="font-medium break-words">{m.contact_name || "Lead sem nome"}</span>
                <span className="ml-auto text-xs text-muted-foreground">{when(m.created_at)}</span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <span>{m.from_stage || "sem etapa"}</span>
                <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" />
                <span className="font-medium">{m.to_stage}</span>
              </div>
              <p className="text-xs text-muted-foreground">
                Por quê: {EVENT_LABELS[m.event] ?? m.event}
                {m.reason ? ` (${m.reason})` : ""}
              </p>
              {m.undone_at && <p className="text-xs text-muted-foreground">Desfeito em {formatDateTime(m.undone_at)}.</p>}
              {done[m.id] && <p className="text-xs">{done[m.id]}</p>}
              {failed[m.id] && <p className="text-xs text-red-700">{failed[m.id]}</p>}
              {m.can_undo && !m.undone_at && !done[m.id] && (
                <div className="flex flex-wrap items-center gap-2">
                  {asking === m.id ? (
                    <>
                      <span className="text-xs text-muted-foreground">
                        Voltar para &quot;{m.from_stage || "sem etapa"}&quot;? Depois disso a IA não mexe mais nesse lead.
                      </span>
                      <Button type="button" size="xs" variant="destructive" disabled={busy === m.id} onClick={() => void undo(m.id)}>
                        {busy === m.id && <Loader2 className="h-3 w-3 animate-spin" />} Sim, desfazer
                      </Button>
                      <Button type="button" size="xs" variant="ghost" disabled={busy === m.id} onClick={() => setAsking(null)}>
                        Não
                      </Button>
                    </>
                  ) : (
                    <Button type="button" size="xs" variant="outline" onClick={() => setAsking(m.id)}>
                      <Undo2 className="h-3 w-3" /> Desfazer
                    </Button>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </FieldSection>
  );
}

// ---------- (c) Fila de follow-up ----------

function Queue({ queue }: { queue: LogResponse["queue"] | null }) {
  const upcoming = (queue ?? []).filter((q) => q.state === "pending" || q.state === "sending").sort((a, b) => a.due_at.localeCompare(b.due_at));
  const sent = (queue ?? []).filter((q) => q.state === "sent");
  const stopped = (queue ?? []).filter((q) => !["pending", "sending", "sent"].includes(q.state));

  return (
    <FieldSection title="Fila de follow-up" description="Próximas mensagens automáticas, as que já foram e as que foram puladas ou estão paradas, com o motivo.">
      {queue === null ? (
        <p className="text-sm text-muted-foreground">Carregando...</p>
      ) : (
        <div className="space-y-4">
          <QueueList title="Próximos envios" items={upcoming} empty="Nenhum follow-up agendado." dateOf={(q) => `Para ${when(q.due_at)}`} />
          <QueueList title="Enviados" items={sent} empty="Nenhum enviado ainda." dateOf={(q) => `Enviado ${when(q.updated_at)}`} />
          <QueueList title="Pulados ou parados" items={stopped} empty="Nenhum pulado ou parado." dateOf={(q) => `Atualizado ${when(q.updated_at)}`} />
        </div>
      )}
    </FieldSection>
  );
}

function QueueList({
  title,
  items,
  empty,
  dateOf,
}: {
  title: string;
  items: LogResponse["queue"];
  empty: string;
  dateOf: (q: LogResponse["queue"][number]) => string;
}) {
  return (
    <div className="space-y-1.5">
      <h3 className="text-sm font-medium">
        {title} <span className="font-normal text-muted-foreground">({items.length})</span>
      </h3>
      {items.length === 0 ? (
        <p className="text-xs text-muted-foreground">{empty}</p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {items.map((q) => (
            <li key={q.id} className="space-y-0.5 px-3 py-2 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium break-words">{q.contact_name || "Lead sem nome"}</span>
                {q.lead_class && <LeadClassBadge klass={q.lead_class} />}
                <span className="ml-auto text-xs text-muted-foreground">{dateOf(q)}</span>
              </div>
              <p className="text-xs text-muted-foreground">
                {q.cadence_name || "Follow-up"}, passo {q.step}
                {q.send_kind ? ` · ${q.send_kind}` : ""} · {QUEUE_STATE_LABELS[q.state] ?? q.state}
              </p>
              {q.reason && <p className="text-xs">Motivo: {q.reason}</p>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
