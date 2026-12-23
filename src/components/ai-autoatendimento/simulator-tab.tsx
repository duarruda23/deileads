"use client";

// Aba "Simulador": a equipe conversa com a IA como se fosse a paciente, usando a configuração da tela
// (mesmo sem salvar). Nada é gravado e nada é enviado. Ao lado, o que a IA entendeu: respostas, pontos,
// classificação, mudança de etapa e próximo follow-up.

import { useEffect, useRef, useState, type ReactNode } from "react";
import { AlertTriangle, ArrowRight, Calculator, Loader2, RotateCcw, Send, ShieldAlert, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  PRAZO_LABELS,
  PRAZO_OPTIONS,
  QUALIFICATION_CUSTOM_FIELD,
  QUALIFICATION_FIELDS,
  type QualificationField,
} from "@/lib/ai-agent/config";
import { describeEvent, type LeadAnswers } from "@/lib/ai-agent/automation";
import type { SimulateRequest, SimulateResponse } from "@/lib/ai-agent/api-types";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { TabProps } from "./types";
import { FieldRow, FieldSection, FieldSelect } from "./field-ui";
import { LeadClassBadge } from "./tab5-lead-class-badge";

type ChatItem =
  | { role: "paciente"; text: string }
  | { role: "ia"; text: string; handoff: NonNullable<SimulateResponse["reply"]>["handoff"] }
  | { role: "gate"; kind: NonNullable<SimulateResponse["gate"]>["kind"]; text: string }
  | { role: "aviso"; text: string };

const GATE_LABELS: Record<NonNullable<SimulateResponse["gate"]>["kind"], string> = {
  out_of_hours: "Fora do horário",
  handoff_keyword: "Palavra de passagem para uma pessoa",
  opt_out: "Pediu para sair",
  line_off: "Linha desligada",
  human_stage: "Etapa da equipe",
};

const DEFAULT_START = "Lead novo";

export function SimulatorTab({ config, stages }: TabProps) {
  const initialStage = stages.find((s) => s.toLowerCase() === DEFAULT_START.toLowerCase()) ?? stages[0] ?? "";
  const [line, setLine] = useState(config.default_line);
  const [startStage, setStartStage] = useState(initialStage);
  const [chat, setChat] = useState<ChatItem[]>([]);
  const [answers, setAnswers] = useState<LeadAnswers>({});
  const [stage, setStage] = useState<string | null>(initialStage || null);
  const [result, setResult] = useState<SimulateResponse | null>(null);
  const [modelError, setModelError] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [chat.length]);

  const lineValid = config.lines.some((l) => l.key === line) ? line : (config.lines[0]?.key ?? "");
  const started = chat.length > 0 || result !== null;

  /** Histórico no formato da rota: só mensagens da paciente e da IA. */
  function historyOf(items: ChatItem[]): SimulateRequest["messages"] {
    return items.flatMap((m) => (m.role === "paciente" || m.role === "ia" ? [{ role: m.role, text: m.text }] : []));
  }

  async function run(items: ChatItem[], callModel: boolean, currentAnswers: LeadAnswers) {
    setBusy(true);
    try {
      const body: SimulateRequest = {
        config,
        line: lineValid,
        messages: historyOf(items),
        answers: currentAnswers,
        stage,
        callModel,
      };
      const res = await fetch("/api/ai-agent/simulate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await res.json().catch(() => null)) as (SimulateResponse & { error?: string }) | null;
      if (!res.ok || !data || !data.score) {
        setChat([...items, { role: "aviso", text: data?.error || "Não foi possível falar com o simulador agora. Tente de novo." }]);
        return;
      }
      const next: ChatItem[] = [...items];
      if (data.gate) next.push({ role: "gate", kind: data.gate.kind, text: data.gate.message });
      if (data.reply) next.push({ role: "ia", text: data.reply.text, handoff: data.reply.handoff });
      if (data.forbidden?.length)
        next.push({
          role: "aviso",
          text: `A IA escreveu ${data.forbidden.map((f) => `"${f}"`).join(", ")}. No atendimento real esta resposta não sairia sozinha: ficaria como rascunho para a recepção revisar.`,
        });
      setChat(next);
      setResult(data);
      setAnswers(data.answers ?? currentAnswers);
      if (data.stage?.to) setStage(data.stage.to);
      if (callModel) setModelError(data.modelError);
    } catch {
      setChat([...items, { role: "aviso", text: "Sem conexão com o servidor. Confira a internet e tente de novo." }]);
    } finally {
      setBusy(false);
    }
  }

  function send() {
    const text = draft.trim();
    if (!text || busy) return;
    setDraft("");
    void run([...chat, { role: "paciente", text }], true, answers);
  }

  function recalc() {
    if (busy) return;
    void run(chat, false, answers);
  }

  function restart() {
    setChat([]);
    setAnswers({});
    setResult(null);
    setModelError(null);
    setDraft("");
    setStage(startStage || null);
  }

  function setAnswer(field: keyof LeadAnswers, value: string | boolean | null) {
    setAnswers((a) => ({ ...a, [field]: value === "" ? null : value }));
  }

  const questionLabel = (f: QualificationField) => config.qualification.questions.find((q) => q.field === f)?.label || QUALIFICATION_CUSTOM_FIELD[f];

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-2 rounded-md border border-dashed bg-muted/40 px-3 py-2 text-sm">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
        <span>
          <strong className="font-medium">Simulação:</strong> nada é gravado e nada é enviado para ninguém. Usa a configuração desta tela, mesmo sem salvar.
        </span>
      </div>

      <FieldSection
        title="Começo da conversa"
        description={started ? "Para trocar a linha ou a etapa, clique em Recomeçar." : "Escolha por qual linha a paciente chegou e em que etapa o lead está."}
        actions={
          <Button type="button" variant="outline" size="sm" onClick={restart} disabled={busy || !started}>
            <RotateCcw className="h-4 w-4" /> Recomeçar
          </Button>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <FieldRow label="De onde o lead veio (linha)" help="Lead do Instagram ou WhatsApp da clínica: linha Clínica. Lead do perfil da Dra. Laisy: linha Dra. Laisy.">
            <FieldSelect
              aria-label="De onde o lead veio (linha)"
              value={lineValid}
              disabled={started}
              onChange={setLine}
              options={config.lines.map((l) => ({ value: l.key, label: l.label || l.key }))}
            />
          </FieldRow>
          <FieldRow label="Etapa inicial do lead">
            <FieldSelect
              aria-label="Etapa inicial do lead"
              value={startStage}
              disabled={started}
              onChange={(v) => {
                setStartStage(v);
                setStage(v || null);
              }}
              options={stages.length ? stages.map((s) => ({ value: s, label: s })) : [{ value: "", label: "Sem etapa" }]}
            />
          </FieldRow>
        </div>
      </FieldSection>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        {/* Conversa */}
        <section className="flex min-h-[26rem] flex-col overflow-hidden rounded-xl border bg-card">
          <div className="flex items-center justify-between gap-2 border-b px-4 py-2 text-sm">
            <span className="font-medium">{config.persona.name || "IA"}</span>
            <span className="truncate text-xs text-muted-foreground">Etapa agora: {stage || "sem etapa"}</span>
          </div>
          <div className="flex-1 space-y-2 overflow-y-auto bg-muted/30 p-3" style={{ maxHeight: "32rem" }}>
            {chat.length === 0 && (
              <p className="py-10 text-center text-sm text-muted-foreground">Escreva como se fosse a paciente. Ex.: &quot;Oi, quanto custa o botox?&quot;</p>
            )}
            {chat.map((m, i) => (
              <ChatBubble key={i} item={m} />
            ))}
            {busy && (
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> A IA está pensando...
              </div>
            )}
            <div ref={endRef} />
          </div>
          <form
            className="flex items-end gap-2 border-t p-2"
            onSubmit={(e) => {
              e.preventDefault();
              send();
            }}
          >
            <Textarea
              rows={1}
              value={draft}
              placeholder="Mensagem da paciente"
              aria-label="Mensagem da paciente"
              className="max-h-32 min-h-9 flex-1"
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  send();
                }
              }}
            />
            <Button type="submit" size="icon-lg" disabled={busy || !draft.trim()} aria-label="Enviar">
              <Send className="h-4 w-4" />
            </Button>
          </form>
        </section>

        {/* Painel do que a IA entendeu */}
        <aside className="space-y-3">
          {modelError && (
            <div className="space-y-1 rounded-xl border border-amber-500/40 bg-amber-50 p-3 text-sm text-amber-900">
              <div className="flex items-center gap-1.5 font-medium">
                <AlertTriangle className="h-4 w-4 shrink-0" /> A IA não respondeu
              </div>
              <p className="break-words text-xs">{modelError}</p>
              <p className="text-xs">Você ainda pode testar: preencha as respostas abaixo e clique em Recalcular para ver pontos, etapa e follow-up.</p>
            </div>
          )}

          <PanelBlock
            title="Respostas coletadas"
            action={
              <Button type="button" size="xs" variant={modelError ? "default" : "outline"} onClick={recalc} disabled={busy}>
                <Calculator className="h-3.5 w-3.5" /> Recalcular
              </Button>
            }
          >
            <div className="space-y-2">
              {QUALIFICATION_FIELDS.map((f) => (
                <div key={f} className="space-y-1">
                  <div className="text-xs text-muted-foreground">{questionLabel(f)}</div>
                  {f === "prazo" ? (
                    <FieldSelect
                      aria-label={questionLabel(f)}
                      value={answers.prazo ?? ""}
                      onChange={(v) => setAnswer("prazo", v)}
                      options={[{ value: "", label: "Sem resposta" }, ...PRAZO_OPTIONS.map((p) => ({ value: p, label: PRAZO_LABELS[p] }))]}
                    />
                  ) : f === "ja_fez" ? (
                    <FieldSelect
                      aria-label={questionLabel(f)}
                      value={answers.ja_fez === true ? "sim" : answers.ja_fez === false ? "nao" : ""}
                      onChange={(v) => setAnswer("ja_fez", v === "" ? null : v === "sim")}
                      options={[
                        { value: "", label: "Sem resposta" },
                        { value: "sim", label: "Sim" },
                        { value: "nao", label: "Não" },
                      ]}
                    />
                  ) : (
                    <Input aria-label={questionLabel(f)} value={(answers[f] as string | null | undefined) ?? ""} placeholder="Sem resposta" onChange={(e) => setAnswer(f, e.target.value)} />
                  )}
                </div>
              ))}
              <div className="space-y-1">
                <div className="text-xs text-muted-foreground">Desqualificado por</div>
                <FieldSelect
                  aria-label="Desqualificado por"
                  value={answers.desqualificado ?? ""}
                  onChange={(v) => setAnswer("desqualificado", v)}
                  options={[
                    { value: "", label: "Não desqualificado" },
                    ...config.qualification.disqualify_reasons.map((r) => ({ value: r, label: r })),
                    ...(answers.desqualificado && !config.qualification.disqualify_reasons.includes(answers.desqualificado)
                      ? [{ value: answers.desqualificado, label: answers.desqualificado }]
                      : []),
                  ]}
                />
              </div>
            </div>
          </PanelBlock>

          <PanelBlock title="Pontos e classificação">
            {!result ? (
              <Empty />
            ) : (
              <div className="space-y-2 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-2xl font-medium tabular-nums">{result.score.score}</span>
                  <span className="text-muted-foreground">pontos</span>
                  <LeadClassBadge klass={result.score.klass} />
                </div>
                {result.score.matched.length > 0 ? (
                  <ul className="space-y-0.5 text-xs">
                    {result.score.matched.map((m, i) => (
                      <li key={i} className="flex justify-between gap-2">
                        <span className="break-words">{m.label}</span>
                        <span className="shrink-0 tabular-nums text-muted-foreground">
                          {m.points > 0 ? "+" : ""}
                          {m.points}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-muted-foreground">Nenhuma regra de pontuação somou ainda.</p>
                )}
                <p className="text-xs text-muted-foreground">
                  {result.score.complete
                    ? "Qualificação completa."
                    : `Falta perguntar: ${result.score.missing.map((f) => questionLabel(f).toLowerCase()).join(", ")}.`}
                </p>
                {result.score.disqualifiedReason && <p className="text-xs">Desqualificado: {result.score.disqualifiedReason}</p>}
                <p className="text-xs text-muted-foreground">Faixas: quente a partir de {config.qualification.thresholds.quente}, morno a partir de {config.qualification.thresholds.morno}.</p>
              </div>
            )}
          </PanelBlock>

          <PanelBlock title="O que aconteceria com a etapa">
            {!result ? (
              <Empty />
            ) : (
              <div className="space-y-2 text-sm">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span>{result.stage.from || "sem etapa"}</span>
                  <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" />
                  <span className="font-medium">{result.stage.to || result.stage.from || "sem etapa"}</span>
                  {!result.stage.to && <span className="text-xs text-muted-foreground">(não muda)</span>}
                </div>
                {result.stage.steps.length > 0 ? (
                  <ul className="space-y-1.5 text-xs">
                    {result.stage.steps.map((s, i) => (
                      <li key={i} className="rounded-md bg-muted/50 px-2 py-1.5">
                        <div className="font-medium">
                          {describeEvent(s.event)}: {s.moved ? `move para ${s.to}` : "não move"}
                        </div>
                        <div className="text-muted-foreground">{s.reason}</div>
                        {s.task && <div>Tarefa para a recepção: {s.task}</div>}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-muted-foreground">Nada nesta mensagem mexe na etapa.</p>
                )}
              </div>
            )}
          </PanelBlock>

          <PanelBlock title="Próximo follow-up">
            {!result ? (
              <Empty />
            ) : !result.followup ? (
              <p className="text-xs text-muted-foreground">Nenhum follow-up seria agendado.</p>
            ) : (
              <div className="space-y-1.5 text-sm">
                <div>
                  <span className="font-medium">{result.followup.cadence}</span>
                  <span className="text-muted-foreground">, passo {result.followup.step}</span>
                </div>
                <div className="text-xs text-muted-foreground">Quando: {formatDateTime(result.followup.dueAt)}</div>
                {result.followup.kind === "template" ? (
                  <div className="text-xs">Modelo da Meta: {result.followup.template || "nenhum"}</div>
                ) : (
                  <div className="whitespace-pre-wrap break-words rounded-md bg-muted/50 px-2 py-1.5 text-xs">{result.followup.text}</div>
                )}
                {result.followup.note && <p className="text-xs text-muted-foreground">{result.followup.note}</p>}
                {result.followup.marksStopped && (
                  <p className="text-xs text-muted-foreground">Ao enviar, vale a regra &quot;parou de responder&quot; da aba Mudança de etapa.</p>
                )}
              </div>
            )}
          </PanelBlock>
        </aside>
      </div>
    </div>
  );
}

function PanelBlock({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="space-y-2 rounded-xl border bg-card p-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-medium">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

function Empty() {
  return <p className="text-xs text-muted-foreground">Mande uma mensagem para ver.</p>;
}

function ChatBubble({ item }: { item: ChatItem }) {
  if (item.role === "aviso") {
    return (
      <div className="mx-auto max-w-[90%] rounded-md border border-amber-500/40 bg-amber-50 px-3 py-1.5 text-center text-xs text-amber-900">{item.text}</div>
    );
  }
  if (item.role === "gate") {
    return (
      <div className="flex justify-start">
        <div className="max-w-[85%] space-y-1 rounded-lg border border-dashed bg-background px-3 py-2 text-sm">
          <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium">
            <ShieldAlert className="h-3 w-3" /> Bloqueio: {GATE_LABELS[item.kind]}
          </span>
          {item.text && <div className="whitespace-pre-wrap break-words">{item.text}</div>}
        </div>
      </div>
    );
  }
  const mine = item.role === "paciente";
  return (
    <div className={cn("flex", mine ? "justify-end" : "justify-start")}>
      <div
        className={cn(
          "max-w-[85%] space-y-1 rounded-lg px-3 py-2 text-sm shadow-sm",
          mine ? "rounded-br-sm bg-foreground text-background" : "rounded-bl-sm border bg-background",
        )}
      >
        <div className="whitespace-pre-wrap break-words">{item.text}</div>
        {item.role === "ia" && item.handoff && (
          <div className="mt-1 space-y-0.5 rounded-md bg-muted px-2 py-1.5 text-xs">
            <div className="flex items-center gap-1 font-medium">
              <UserRound className="h-3 w-3" /> Passou para uma pessoa: {item.handoff.label}
            </div>
            {item.handoff.note && <div className="text-muted-foreground">{item.handoff.note}</div>}
          </div>
        )}
      </div>
    </div>
  );
}
