"use client";

// Aba "Demonstração (fase 0)" da tela IA de autoatendimento: IA (modo rascunho), passagem para humano e fila de
// follow-up. Era a página /ia antes da tela de configuração.
// Nenhum número de WhatsApp conectado: o "paciente" é simulado aqui e as mensagens "enviadas" ficam só no banco
// (WHATSAPP_SEND_DRY_RUN). Dados de exemplo, fictícios.

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Bot, Hand, Play, RotateCcw, Send, Trash2, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { HANDOFF_LABELS, isHandoffReason } from "@/lib/ai-agent/rules";
import { formatDateTime, formatRelativeDay, formatTime } from "@/lib/format";

interface Conv {
  id: string;
  ai_line: string | null;
  ai_state: string;
  ai_handoff_reason: string | null;
  ai_handoff_note: string | null;
  last_message_text: string | null;
  contact: { name: string | null; opted_out_at: string | null } | null;
}
interface Draft {
  id: string;
  conversation_id: string;
  content: string | null;
  status: string;
  handoff_reason: string | null;
  handoff_note: string | null;
  error: string | null;
  created_at: string;
}
interface Job {
  id: string;
  conversation_id: string;
  step: number;
  due_at: string;
  state: string;
  send_kind: string | null;
  reason: string | null;
}
interface Msg {
  id: string;
  sender_type: "customer" | "agent" | "bot";
  content_type: string;
  content_text: string | null;
  template_name: string | null;
  created_at: string;
}
interface Overview {
  settings: { enabled: boolean; mode: string; model: string; scale: number; lines: Record<string, string>; prices?: Record<string, { table: { item: string; price: string }[]; note: string | null }> } | null;
  dryRun: boolean;
  aiKey: boolean;
  conversations: Conv[];
  stages: Record<string, string | null>;
  drafts: Draft[];
  jobs: Job[];
  messages: Msg[];
}

const JOB_LABEL: Record<string, string> = {
  pending: "agendado",
  sending: "enviando",
  sent: "enviado",
  skipped: "pulado",
  waiting_template: "esperando modelo aprovado",
  canceled: "cancelado",
  failed: "falhou",
};

function when(iso: string) {
  const d = new Date(iso);
  const diff = Math.round((d.getTime() - Date.now()) / 1000);
  const abs = Math.abs(diff);
  const txt = abs < 60 ? `${abs}s` : abs < 3600 ? `${Math.round(abs / 60)}min` : `${Math.round(abs / 3600)}h`;
  return diff >= 0 ? `em ${txt}` : `há ${txt}`;
}

/** Hora (14:05) se for hoje; senão data e hora (03/12/2026 14:05). Sempre 24 h, fuso de Recife. */
function stamp(iso: string) {
  return formatRelativeDay(iso) === formatRelativeDay(new Date()) ? formatTime(iso) : formatDateTime(iso);
}

async function post(body: Record<string, unknown>) {
  const res = await fetch("/api/ai-agent", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? "falhou");
  return json;
}

const OUTCOME: Record<string, string> = {
  draft: "A IA escreveu um rascunho",
  sent: "A IA respondeu",
  handoff: "A IA passou para a recepção",
  human_handles: "Conversa com a recepção: a IA não responde",
  opt_out_registered: "Pedido de saída registrado: nada mais é enviado",
  opted_out: "Contato saiu: nada é enviado",
  stale: "Chegou mensagem nova antes: resposta descartada",
  disabled: "IA desligada para esta conta",
  error: "A IA não conseguiu responder (veja o rascunho com erro)",
};

export function DemoTab() {
  const [data, setData] = useState<Overview | null>(null);
  const [denied, setDenied] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [newName, setNewName] = useState("");
  const [newText, setNewText] = useState("");
  const [reply, setReply] = useState("");
  const [edit, setEdit] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/ai-agent${selected ? `?conversation=${selected}` : ""}`, { cache: "no-store" });
      if (res.status === 403) return setDenied(true);
      if (!res.ok) return setLoadError(true);
      setData(await res.json());
      setLoadError(false);
    } catch {
      setLoadError(true);
    }
  }, [selected]);

  useEffect(() => {
    load();
    const t = setInterval(load, 3000);
    return () => clearInterval(t);
  }, [load]);

  async function run(fn: () => Promise<unknown>, ok?: string) {
    setBusy(true);
    try {
      const r = (await fn()) as { outcome?: string } | undefined;
      if (r?.outcome) toast(OUTCOME[r.outcome] ?? r.outcome);
      else if (ok) toast.success(ok);
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "falhou");
    } finally {
      setBusy(false);
    }
  }

  if (denied) return <div className="p-6 text-sm text-muted-foreground">Esta tela não está liberada para a sua conta.</div>;
  if (!data && loadError) {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center gap-3 p-6 text-center">
        <p className="text-sm text-muted-foreground">
          Não foi possível carregar a IA agora. O servidor ainda não está configurado (falta a chave de serviço do banco) ou caiu. Tente de novo em instantes.
        </p>
        <Button size="sm" variant="outline" onClick={() => load()}>
          <RotateCcw className="mr-1 h-4 w-4" /> Tentar de novo
        </Button>
      </div>
    );
  }
  if (!data) return <div className="p-6 text-sm text-muted-foreground">Carregando…</div>;

  const conv = data.conversations.find((c) => c.id === selected) ?? null;
  const pendingDraft = conv ? data.drafts.find((d) => d.conversation_id === conv.id && d.status === "pending") : undefined;
  const lastError = conv ? data.drafts.find((d) => d.conversation_id === conv.id && d.status === "error") : undefined;
  const convJobs = data.jobs.filter((j) => !conv || j.conversation_id === conv.id);
  const scaleNote =
    data.settings && data.settings.scale < 1
      ? `Prazos encurtados para a demonstração: 2 h viram ${Math.max(1, Math.round(7200 * data.settings.scale))} s e a janela de 24 h vira ${Math.round(86400 * data.settings.scale)} s.`
      : "Prazos reais.";

  return (
    <div className="flex flex-col gap-4">
      {loadError && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-destructive/40 px-3 py-2 text-xs text-destructive">
          A tela parou de atualizar: o servidor não respondeu. Tentando de novo a cada 3 s.
          <Button size="sm" variant="ghost" className="h-7" onClick={() => load()}>
            Tentar de novo
          </Button>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-base font-medium">Demonstração (fase 0)</h2>
        {data.settings?.mode === "draft" && <Badge variant="secondary">modo rascunho: a recepção aprova cada resposta</Badge>}
        {data.dryRun && <Badge variant="outline">sem WhatsApp conectado: nada sai para fora</Badge>}
        {!data.aiKey && <Badge variant="destructive">chave da IA não configurada</Badge>}
        <span className="text-xs text-muted-foreground">{scaleNote}</span>
        <p className="w-full text-sm text-muted-foreground">
          Conversas de teste gravadas no CRM, sem WhatsApp: você faz o papel da paciente, a IA responde em rascunho e a recepção aprova.
        </p>
      </div>

      <div className="grid gap-4 lg:h-[75dvh] lg:grid-cols-[280px_1fr_340px]">
        {/* Conversas */}
        <section className="flex max-h-[70dvh] flex-col gap-3 rounded-lg border p-3 lg:max-h-none lg:min-h-0">
          <div className="space-y-2">
            <p className="text-sm font-medium">Paciente de exemplo</p>
            <Input placeholder="Nome fictício" value={newName} onChange={(e) => setNewName(e.target.value)} />
            <Textarea rows={2} placeholder="Primeira mensagem (ex.: quanto custa o botox?)" value={newText} onChange={(e) => setNewText(e.target.value)} />
            <Button
              size="sm"
              className="w-full"
              disabled={busy || !newName.trim()}
              onClick={() =>
                run(async () => {
                  const r = await post({ action: "new_lead", name: newName, text: newText });
                  setSelected(r.conversationId);
                  setNewName("");
                  setNewText("");
                  return r;
                }, "Lead criado")
              }
            >
              <UserPlus className="mr-1 h-4 w-4" /> Simular lead novo
            </Button>
          </div>
          <ul className="min-h-0 flex-1 space-y-1 overflow-y-auto">
            {data.conversations.map((c) => (
              <li key={c.id}>
                <button
                  onClick={() => setSelected(c.id)}
                  className={`w-full rounded-md px-2 py-2 text-left text-sm hover:bg-muted ${selected === c.id ? "bg-muted" : ""}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-medium">{c.contact?.name ?? "Sem nome"}</span>
                    {c.ai_state === "human" ? <Hand className="h-3.5 w-3.5 shrink-0 text-amber-600" /> : <Bot className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
                  </div>
                  <div className="truncate text-xs text-muted-foreground">
                    {(c.ai_line && data.settings?.lines[c.ai_line]) || "linha não definida"} · {data.stages[c.id] ?? "sem card"}
                  </div>
                </button>
              </li>
            ))}
          </ul>
        </section>

        {/* Conversa selecionada */}
        <section className="flex h-[80dvh] min-w-0 flex-col rounded-lg border lg:h-auto lg:min-h-0">
          {!conv ? (
            <div className="m-auto p-6 text-sm text-muted-foreground">Crie um lead de exemplo ou escolha uma conversa.</div>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2 border-b p-3">
                <span className="min-w-0 truncate font-medium">{conv.contact?.name}</span>
                <Badge variant="outline">{(conv.ai_line && data.settings?.lines[conv.ai_line]) || "linha não definida"}</Badge>
                <Badge variant="outline">{data.stages[conv.id] ?? "sem card"}</Badge>
                {conv.contact?.opted_out_at && <Badge variant="destructive">pediu para sair</Badge>}
                {conv.ai_line && data.settings?.prices?.[conv.ai_line] && (
                  <span className="w-full break-words text-xs text-muted-foreground">
                    {data.settings.prices[conv.ai_line].table.length
                      ? "Tabela da linha: " + data.settings.prices[conv.ai_line].table.map((p) => `${p.item} ${p.price}`).join(" · ")
                      : "Esta linha não passa preço de procedimento."}
                    {data.settings.prices[conv.ai_line].note && (
                      <span className="ml-1 font-medium text-amber-600">({data.settings.prices[conv.ai_line].note})</span>
                    )}
                  </span>
                )}
                <div className="ml-auto">
                  {conv.ai_state === "human" ? (
                    <Button size="sm" variant="outline" disabled={busy} onClick={() => run(() => post({ action: "state", conversationId: conv.id, state: "ai" }), "Conversa devolvida para a IA")}>
                      <RotateCcw className="mr-1 h-4 w-4" /> Devolver para a IA
                    </Button>
                  ) : (
                    <Button size="sm" variant="outline" disabled={busy} onClick={() => run(() => post({ action: "state", conversationId: conv.id, state: "human" }), "Recepção assumiu a conversa")}>
                      <Hand className="mr-1 h-4 w-4" /> Assumir conversa
                    </Button>
                  )}
                </div>
              </div>

              {conv.ai_state === "human" && (
                <div className="border-b bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100">
                  Com a recepção
                  {conv.ai_handoff_reason && isHandoffReason(conv.ai_handoff_reason) ? `: ${HANDOFF_LABELS[conv.ai_handoff_reason]}` : ""}
                  {conv.ai_handoff_note ? `. ${conv.ai_handoff_note}` : ""}. A IA e o follow-up param nesta conversa.
                </div>
              )}

              <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
                {data.messages.map((m) => (
                  <div key={m.id} className={`flex ${m.sender_type === "customer" ? "justify-start" : "justify-end"}`}>
                    <div className={`max-w-[85%] break-words whitespace-pre-wrap rounded-lg px-3 py-2 text-sm ${m.sender_type === "customer" ? "bg-muted" : "bg-primary text-primary-foreground"}`}>
                      {m.content_type === "template" ? <em>Modelo enviado: {m.template_name}</em> : m.content_text}
                      <div className="mt-1 text-[10px] opacity-70">
                        {m.sender_type === "customer" ? "paciente" : m.sender_type === "bot" ? "clínica (IA aprovada / follow-up)" : "recepção"} · <span title={formatDateTime(m.created_at)}>{stamp(m.created_at)}</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {pendingDraft && (
                <div className="space-y-2 border-t bg-muted/40 p-3">
                  <div className="flex flex-wrap items-center gap-2 text-sm font-medium">
                    <Bot className="h-4 w-4" /> Rascunho da IA
                    {pendingDraft.handoff_reason && isHandoffReason(pendingDraft.handoff_reason) && (
                      <Badge variant="secondary">passou para a recepção: {HANDOFF_LABELS[pendingDraft.handoff_reason]}</Badge>
                    )}
                  </div>
                  <Textarea rows={3} value={edit[pendingDraft.id] ?? pendingDraft.content ?? ""} onChange={(e) => setEdit({ ...edit, [pendingDraft.id]: e.target.value })} />
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" disabled={busy} onClick={() => run(() => post({ action: "approve", draftId: pendingDraft.id, text: edit[pendingDraft.id] ?? "" }), "Resposta enviada")}>
                      <Send className="mr-1 h-4 w-4" /> Aprovar e enviar
                    </Button>
                    <Button size="sm" variant="ghost" disabled={busy} onClick={() => run(() => post({ action: "discard", draftId: pendingDraft.id }), "Rascunho descartado")}>
                      <Trash2 className="mr-1 h-4 w-4" /> Descartar
                    </Button>
                  </div>
                </div>
              )}
              {!pendingDraft && lastError && <div className="border-t px-3 py-2 text-xs text-destructive">Última tentativa da IA: {lastError.error}</div>}

              <div className="flex flex-col gap-2 border-t p-3 sm:flex-row">
                <Input
                  placeholder="Responder como o paciente…"
                  value={reply}
                  onChange={(e) => setReply(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && reply.trim() && !busy) {
                      const text = reply;
                      setReply("");
                      run(() => post({ action: "simulate", conversationId: conv.id, text }));
                    }
                  }}
                />
                <Button
                  disabled={busy || !reply.trim()}
                  onClick={() => {
                    const text = reply;
                    setReply("");
                    run(() => post({ action: "simulate", conversationId: conv.id, text }));
                  }}
                >
                  Enviar como paciente
                </Button>
              </div>
            </>
          )}
        </section>

        {/* Fila de follow-up */}
        <section className="flex max-h-[70dvh] flex-col gap-3 rounded-lg border p-3 lg:max-h-none lg:min-h-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-medium">Fila de follow-up {conv ? "desta conversa" : "(todas)"}</p>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => run(() => post({ action: "process_queue" }), "Fila processada")}>
              <Play className="mr-1 h-4 w-4" /> Processar agora
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            Sem resposta: 2 h, 20 h, 2 dias, 5 dias e 10 dias. Dentro de 24 h da última mensagem do paciente sai texto livre; fora disso, só modelo aprovado pela Meta. Qualquer resposta do paciente cancela a fila.
          </p>
          <ul className="min-h-0 flex-1 space-y-2 overflow-y-auto">
            {convJobs.length === 0 && <li className="text-xs text-muted-foreground">Nada na fila.</li>}
            {convJobs.map((j) => (
              <li key={j.id} className="rounded-md border p-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-medium">Passo {j.step}</span>
                  <Badge variant={j.state === "sent" ? "default" : j.state === "pending" ? "secondary" : "outline"}>{JOB_LABEL[j.state] ?? j.state}</Badge>
                </div>
                <div className="text-muted-foreground">
                  {j.state === "pending" ? `sai ${when(j.due_at)} (${stamp(j.due_at)})` : j.send_kind ?? ""}
                  {j.reason ? ` · ${j.reason}` : ""}
                </div>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
