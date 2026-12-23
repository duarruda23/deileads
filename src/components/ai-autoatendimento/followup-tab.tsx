"use client";

// Aba "Follow-up": mensagens automáticas para quem parou de responder. Cadências em ordem (a primeira que
// serve para o lead vence), cada uma com passos "depois de X horas". Passo que cair fora da janela de 24 h
// do WhatsApp só sai com modelo aprovado pela Meta.

import { useRef } from "react";
import { AlertTriangle, Info, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  DEFAULT_MAX_PHASE_MESSAGES,
  LEAD_CLASSES,
  LEAD_CLASS_LABELS,
  MAX_PHASE_MESSAGES,
  REENGAGE_CADENCE,
  expandPhases,
  type AgentConfig,
  type Cadence,
  type FollowupStep,
  type ReengagePhase,
} from "@/lib/ai-agent/config";
import { renderFollowupText } from "@/lib/ai-agent/automation";
import type { TabProps } from "./types";
import { FieldConfirmButton, FieldMoveButtons, FieldReadOnlyNotice, FieldRow, FieldSection, FieldSelect, moveItem, newId } from "./field-ui";
import { Tab5RulesBox, Tab5ToggleChips, hoursLabel, isApproved, templateStatusLabel } from "./tab5-ui";

const EXAMPLE_VARS = { nome: "Maria", procedimento: "botox" };
const MAX_STEPS = 10;
const MAX_CADENCES = 20;

const DAY_NAMES = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];

/** "segunda a sexta, 8h às 19h; sábado, 8h às 13h" */
export function hoursSummary(hours: AgentConfig["hours"]): string {
  const fmt = (n: number) => (Number.isInteger(n) ? `${n}h` : `${Math.floor(n)}h${String(Math.round((n % 1) * 60)).padStart(2, "0")}`);
  const groups: { from: number; to: number; range: string }[] = [];
  for (let d = 0; d < 7; d++) {
    const r = hours.days[String(d)];
    if (!r) continue;
    const range = `${fmt(r[0])} às ${fmt(r[1])}`;
    const last = groups.at(-1);
    if (last && last.to === d - 1 && last.range === range) last.to = d;
    else groups.push({ from: d, to: d, range });
  }
  if (!groups.length) return "nenhum dia marcado";
  return groups
    .map((g) => `${g.from === g.to ? DAY_NAMES[g.from] : `${DAY_NAMES[g.from]} a ${DAY_NAMES[g.to]}`}, ${g.range}`)
    .join("; ");
}

export function FollowupTab({ config, onChange, canEdit, stages, templates }: TabProps) {
  const disabled = !canEdit;
  const cadences = config.followup.cadences;
  const statusOf = (name: string) => templates.find((t) => t.name === name)?.status ?? null;

  function setCadences(next: Cadence[]) {
    onChange({ ...config, followup: { ...config.followup, cadences: next } });
  }
  function setCadence(index: number, patch: Partial<Cadence>) {
    setCadences(cadences.map((c, i) => (i === index ? { ...c, ...patch } : c)));
  }
  function setStep(ci: number, si: number, patch: Partial<FollowupStep>) {
    setCadence(ci, { steps: cadences[ci].steps.map((s, i) => (i === si ? { ...s, ...patch } : s)) });
  }
  function addCadence() {
    const c: Cadence = {
      id: newId("c"),
      name: "Nova cadência",
      enabled: true,
      stages: [],
      classes: [],
      steps: [{ after_hours: 2, text: "Oi, {{nome}}! Ficou com alguma dúvida? Posso te ajudar.", template: "" }],
    };
    setCadences([...cadences, c]);
  }
  function addReengage() {
    setCadences([{ ...structuredClone(REENGAGE_CADENCE), id: newId("c") }, ...cadences]);
  }
  function addStep(ci: number) {
    const steps = cadences[ci].steps;
    setCadence(ci, { steps: [...steps, { after_hours: 24, text: "", template: "" }] });
  }

  const templateOptions = (current: string) => [
    { value: "", label: "Sem modelo" },
    ...templates.map((t) => ({ value: t.name, label: `${t.name} (${templateStatusLabel(t.status)})` })),
    ...(current && !templates.some((t) => t.name === current) ? [{ value: current, label: `${current} (não encontrado na conta)` }] : []),
  ];

  return (
    <div className="space-y-4">
      <FieldReadOnlyNotice canEdit={canEdit} />

      <Tab5RulesBox
        title="Como o follow-up funciona"
        items={[
          <>Só envia em horário comercial ({hoursSummary(config.hours)}), o mesmo da aba Status.</>,
          "Para na hora quando a paciente responde, quando alguém da equipe assume a conversa, quando o lead muda de etapa ou quando a paciente pede para sair.",
          "Não manda nada para lead em etapa da equipe (Orçamento, Fechou) nem no funil Base de recorrência. Isso fica na aba Mudança de etapa.",
          "Depois de 24 h sem mensagem da paciente, o WhatsApp só aceita modelo aprovado pela Meta. Por isso cada passo pode ter um texto (dentro das 24 h) e um modelo (fora delas).",
          <>Quando a cadência termina sem resposta, vale a regra &quot;follow-up encerrado&quot; da aba Mudança de etapa.</>,
        ]}
      />

      <FieldSection
        title="Limite por lead"
        description="Número máximo de mensagens de follow-up que um lead recebe, somando todas as cadências de passos. As cadências por fases têm limite próprio."
      >
        <div className="flex items-center gap-2">
          <Input
            type="number"
            min={1}
            max={20}
            className="w-24"
            disabled={disabled}
            value={config.followup.max_steps_per_lead}
            onChange={(e) => {
              const n = Math.min(20, Math.max(1, Math.round(Number(e.target.value) || 1)));
              onChange({ ...config, followup: { ...config.followup, max_steps_per_lead: n } });
            }}
            aria-label="Limite de mensagens por lead"
          />
          <span className="text-sm text-muted-foreground">mensagens por lead</span>
        </div>
      </FieldSection>

      <FieldSection
        title="Cadências"
        description="A IA olha as cadências de cima para baixo e usa a primeira que serve para a etapa e a classificação do lead. Deixe as mais específicas em cima."
        actions={
          <span className="inline-flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" disabled={disabled || cadences.length >= MAX_CADENCES} onClick={addReengage}>
              <Plus className="h-4 w-4" /> Cadência por fases
            </Button>
            <Button type="button" variant="outline" size="sm" disabled={disabled || cadences.length >= MAX_CADENCES} onClick={addCadence}>
              <Plus className="h-4 w-4" /> Cadência por passos
            </Button>
          </span>
        }
      >
        {cadences.length === 0 && <p className="text-sm text-muted-foreground">Nenhuma cadência: a IA não manda follow-up.</p>}
        <div className="space-y-4">
          {cadences.map((cad, ci) => {
            // Horas desde a última mensagem até cada passo (soma dos "depois de X horas").
            const totals = cad.steps.reduce<number[]>((acc, s) => [...acc, (acc.at(-1) ?? 0) + s.after_hours], []);
            return (
              <div key={cad.id} className={"space-y-3 rounded-lg border p-3 " + (cad.enabled ? "" : "bg-muted/30")}>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-md bg-muted px-2 py-0.5 text-xs font-medium">{ci + 1}ª</span>
                  <Input
                    value={cad.name}
                    disabled={disabled}
                    aria-label="Nome da cadência"
                    className="min-w-0 flex-1 basis-48 font-medium"
                    onChange={(e) => setCadence(ci, { name: e.target.value })}
                  />
                  <label className="inline-flex items-center gap-2 text-sm">
                    <Switch checked={cad.enabled} disabled={disabled} onCheckedChange={(v) => setCadence(ci, { enabled: v })} />
                    {cad.enabled ? "Ligada" : "Desligada"}
                  </label>
                  <FieldMoveButtons index={ci} total={cadences.length} disabled={disabled} onMove={(a, b) => setCadences(moveItem(cadences, a, b))} />
                  <FieldConfirmButton question="Remover esta cadência?" confirmLabel="Remover" disabled={disabled} onConfirm={() => setCadences(cadences.filter((_, i) => i !== ci))}>
                    <Trash2 className="h-4 w-4" /> <span className="sr-only sm:not-sr-only">Remover</span>
                  </FieldConfirmButton>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <FieldRow label="Vale para as etapas">
                    <Tab5ToggleChips
                      options={[...stages, ...cad.stages.filter((s) => !stages.includes(s))].map((s) => ({ value: s, label: s }))}
                      value={cad.stages}
                      disabled={disabled}
                      onChange={(v) => setCadence(ci, { stages: v })}
                      emptyHint="Nenhuma marcada: vale em todas as etapas."
                    />
                  </FieldRow>
                  <FieldRow label="Vale para as classificações">
                    <Tab5ToggleChips
                      options={LEAD_CLASSES.map((c) => ({ value: c, label: LEAD_CLASS_LABELS[c] }))}
                      value={cad.classes}
                      disabled={disabled}
                      onChange={(v) => setCadence(ci, { classes: v })}
                      emptyHint="Nenhuma marcada: vale para todas, inclusive lead ainda sem classificação."
                    />
                  </FieldRow>
                </div>

                {cad.phases?.length ? (
                  <PhasesEditor
                    cadence={cad}
                    disabled={disabled}
                    templateOptions={templateOptions}
                    statusOf={statusOf}
                    onChange={(patch) => setCadence(ci, patch)}
                  />
                ) : (
                <div className="space-y-2">
                  <div className="text-sm font-medium">Passos</div>
                  {cad.steps.length === 0 && <p className="text-sm text-muted-foreground">Sem passos: esta cadência não manda nada.</p>}
                  {cad.steps.map((step, si) => {
                    const cumulative = totals[si];
                    const outside = cumulative >= 24;
                    const tplOk = !!step.template && isApproved(statusOf(step.template));
                    const preview = step.text ? renderFollowupText(step.text, EXAMPLE_VARS) : "";
                    const stalled = outside ? !tplOk : !step.text.trim() && !tplOk;
                    return (
                      <div key={si} className="space-y-3 rounded-md border bg-background p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-sm font-medium">Passo {si + 1}</span>
                          <span className="inline-flex items-center">
                            <FieldMoveButtons index={si} total={cad.steps.length} disabled={disabled} onMove={(a, b) => setCadence(ci, { steps: moveItem(cad.steps, a, b) })} />
                            <FieldConfirmButton
                              question="Remover este passo?"
                              confirmLabel="Remover"
                              size="icon-sm"
                              disabled={disabled}
                              onConfirm={() => setCadence(ci, { steps: cad.steps.filter((_, i) => i !== si) })}
                            >
                              <Trash2 className="h-4 w-4" />
                              <span className="sr-only">Remover passo</span>
                            </FieldConfirmButton>
                          </span>
                        </div>

                        <FieldRow
                          label={si === 0 ? "Depois de quantas horas sem resposta" : "Depois de quantas horas do passo anterior"}
                          help={`Cerca de ${hoursLabel(cumulative)} depois da última mensagem${outside ? ": fora da janela de 24 h." : ": dentro da janela de 24 h."}`}
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <Input
                              type="number"
                              min={0.25}
                              max={1440}
                              step={0.25}
                              className="w-28"
                              disabled={disabled}
                              value={step.after_hours}
                              aria-label="Horas"
                              onChange={(e) => {
                                const n = Number(e.target.value);
                                setStep(ci, si, { after_hours: Number.isFinite(n) ? Math.min(1440, Math.max(0.25, n)) : 24 });
                              }}
                            />
                            <span className="text-sm text-muted-foreground">
                              horas{step.after_hours >= 24 ? ` (${hoursLabel(step.after_hours)})` : ""}
                            </span>
                          </div>
                        </FieldRow>

                        <StepText value={step.text} disabled={disabled} onChange={(v) => setStep(ci, si, { text: v })} />
                        {preview && (
                          <div className="rounded-md bg-muted/50 px-3 py-2 text-sm">
                            <div className="text-xs text-muted-foreground">Como a paciente {EXAMPLE_VARS.nome} vai ler:</div>
                            <div className="whitespace-pre-wrap break-words">{preview}</div>
                          </div>
                        )}

                        <FieldRow label="Modelo aprovado pela Meta (para fora da janela de 24 h)">
                          <FieldSelect
                            aria-label="Modelo aprovado pela Meta"
                            value={step.template}
                            disabled={disabled}
                            options={templateOptions(step.template)}
                            onChange={(v) => setStep(ci, si, { template: v })}
                          />
                        </FieldRow>

                        {stalled && (
                          <p className="flex items-start gap-1.5 text-xs text-amber-700">
                            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                            {outside
                              ? "Este passo cai fora da janela de 24 h: fica parado até ter um modelo aprovado."
                              : "Sem texto e sem modelo aprovado: este passo fica parado até ter um modelo aprovado."}
                          </p>
                        )}
                        {outside && step.text.trim() && tplOk && (
                          <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
                            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                            Se a paciente não tiver escrito nas últimas 24 h, vai o modelo {step.template} no lugar do texto.
                          </p>
                        )}
                      </div>
                    );
                  })}
                  <Button type="button" variant="outline" size="sm" disabled={disabled || cad.steps.length >= MAX_STEPS} onClick={() => addStep(ci)}>
                    <Plus className="h-4 w-4" /> Adicionar passo
                  </Button>
                </div>
                )}
              </div>
            );
          })}
        </div>
      </FieldSection>
    </div>
  );
}

/** Texto do passo com botões que inserem {{nome}} e {{procedimento}} onde está o cursor. */
function StepText({ value, onChange, disabled }: { value: string; onChange: (v: string) => void; disabled: boolean }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  function insert(token: string) {
    const el = ref.current;
    const start = el?.selectionStart ?? value.length;
    const end = el?.selectionEnd ?? value.length;
    const next = value.slice(0, start) + token + value.slice(end);
    onChange(next);
    requestAnimationFrame(() => {
      if (!el) return;
      el.focus();
      el.setSelectionRange(start + token.length, start + token.length);
    });
  }
  return (
    <FieldRow label="Texto (dentro da janela de 24 h)" help="Deixe em branco se o passo só usa modelo.">
      <Textarea ref={ref} rows={3} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} placeholder="Oi, {{nome}}! ..." />
      <div className="flex flex-wrap gap-1.5">
        <Button type="button" size="xs" variant="outline" disabled={disabled} onClick={() => insert("{{nome}}")}>
          + nome da paciente
        </Button>
        <Button type="button" size="xs" variant="outline" disabled={disabled} onClick={() => insert("{{procedimento}}")}>
          + procedimento
        </Button>
      </div>
    </FieldRow>
  );
}

const dayLabel = (d: number) => (Number.isInteger(d) ? String(d) : d.toFixed(1).replace(".", ","));

/** Cadência por fases: "a cada X dias até o dia Y", com mensagens que se revezam e a prévia dos dias de envio. */
function PhasesEditor({
  cadence,
  disabled,
  onChange,
  templateOptions,
  statusOf,
}: {
  cadence: Cadence;
  disabled: boolean;
  onChange: (patch: Partial<Cadence>) => void;
  templateOptions: (current: string) => { value: string; label: string }[];
  statusOf: (name: string) => string | null;
}) {
  const phases = cadence.phases ?? [];
  const max = cadence.max_messages ?? DEFAULT_MAX_PHASE_MESSAGES;
  const plan = expandPhases(phases, max);

  function setPhases(next: ReengagePhase[]) {
    onChange({ phases: next });
  }
  function setPhase(i: number, patch: Partial<ReengagePhase>) {
    setPhases(phases.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  }
  function setMessage(i: number, mi: number, patch: Partial<ReengagePhase["messages"][number]>) {
    setPhase(i, { messages: phases[i].messages.map((m, k) => (k === mi ? { ...m, ...patch } : m)) });
  }

  return (
    <div className="space-y-3">
      <FieldRow
        label="Dias de envio (contados da última mensagem nossa sem resposta)"
        help="Cada envio cai no próximo horário comercial. Se a paciente responder, a cadência para e recomeça do zero na próxima vez que ela parar de responder."
      >
        <p className="rounded-md bg-muted/50 px-3 py-2 text-sm">
          {plan.length ? plan.map((s) => dayLabel(s.day)).join(", ") : "Nenhum envio: confira as fases."}
          {plan.length >= max ? ` (para no limite de ${max} mensagens)` : ""}
        </p>
      </FieldRow>

      <FieldRow label="Limite de mensagens desta cadência">
        <div className="flex items-center gap-2">
          <Input
            type="number"
            min={1}
            max={MAX_PHASE_MESSAGES}
            className="w-24"
            disabled={disabled}
            value={max}
            aria-label="Limite de mensagens desta cadência"
            onChange={(e) => onChange({ max_messages: Math.min(MAX_PHASE_MESSAGES, Math.max(1, Math.round(Number(e.target.value) || 1))) })}
          />
          <span className="text-sm text-muted-foreground">mensagens</span>
        </div>
      </FieldRow>

      {phases.map((ph, i) => {
        const last = i === phases.length - 1;
        return (
          <div key={i} className="space-y-3 rounded-md border bg-background p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-medium">Fase {i + 1}</span>
              <FieldConfirmButton
                question="Remover esta fase?"
                confirmLabel="Remover"
                size="icon-sm"
                disabled={disabled || phases.length <= 1}
                onConfirm={() => setPhases(phases.filter((_, j) => j !== i))}
              >
                <Trash2 className="h-4 w-4" />
                <span className="sr-only">Remover fase</span>
              </FieldConfirmButton>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <FieldRow label="Uma mensagem a cada">
                <div className="flex items-center gap-2">
                  <Input
                    type="number"
                    min={0.25}
                    max={120}
                    step={0.25}
                    className="w-24"
                    disabled={disabled}
                    value={ph.every_days}
                    aria-label="Intervalo em dias"
                    onChange={(e) => setPhase(i, { every_days: Math.min(120, Math.max(0.25, Number(e.target.value) || 1)) })}
                  />
                  <span className="text-sm text-muted-foreground">dia(s)</span>
                </div>
              </FieldRow>
              <FieldRow label="Até o dia" help={last ? "Em branco: sem fim (para no limite de mensagens)." : undefined}>
                <Input
                  type="number"
                  min={1}
                  className="w-24"
                  disabled={disabled}
                  value={ph.until_day ?? ""}
                  placeholder="sem fim"
                  aria-label="Até o dia"
                  onChange={(e) => setPhase(i, { until_day: e.target.value === "" ? null : Math.max(1, Math.round(Number(e.target.value) || 1)) })}
                />
              </FieldRow>
            </div>
            <label className="inline-flex items-center gap-2 text-sm">
              <Switch checked={ph.marks_stopped} disabled={disabled} onCheckedChange={(v) => setPhase(i, { marks_stopped: v })} />
              Ao começar esta fase, aplicar a regra &quot;parou de responder&quot; (aba Mudança de etapa)
            </label>

            <div className="space-y-2">
              <div className="text-sm font-medium">Mensagens (se revezam a cada envio)</div>
              {ph.messages.map((m, mi) => {
                const tplOk = !!m.template && isApproved(statusOf(m.template));
                return (
                  <div key={mi} className="space-y-2 rounded-md border p-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-muted-foreground">Mensagem {mi + 1}</span>
                      <FieldConfirmButton
                        question="Remover esta mensagem?"
                        confirmLabel="Remover"
                        size="icon-sm"
                        disabled={disabled || ph.messages.length <= 1}
                        onConfirm={() => setPhase(i, { messages: ph.messages.filter((_, k) => k !== mi) })}
                      >
                        <Trash2 className="h-4 w-4" />
                        <span className="sr-only">Remover mensagem</span>
                      </FieldConfirmButton>
                    </div>
                    <StepText value={m.text} disabled={disabled} onChange={(v) => setMessage(i, mi, { text: v })} />
                    <FieldRow label="Modelo aprovado pela Meta (para fora da janela de 24 h)">
                      <FieldSelect
                        aria-label="Modelo aprovado pela Meta"
                        value={m.template}
                        disabled={disabled}
                        options={templateOptions(m.template)}
                        onChange={(v) => setMessage(i, mi, { template: v })}
                      />
                    </FieldRow>
                    {!tplOk && (
                      <p className="flex items-start gap-1.5 text-xs text-amber-700">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        Depois de 24 h sem resposta o WhatsApp só aceita modelo aprovado. Sem modelo aprovado, esta mensagem fica parada.
                      </p>
                    )}
                  </div>
                );
              })}
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={disabled || ph.messages.length >= 50}
                onClick={() => setPhase(i, { messages: [...ph.messages, { text: "", template: "" }] })}
              >
                <Plus className="h-4 w-4" /> Adicionar mensagem
              </Button>
            </div>
          </div>
        );
      })}
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={disabled || phases.length >= 6}
        onClick={() => setPhases([...phases, { every_days: 30, until_day: null, marks_stopped: false, messages: [{ text: "", template: "" }] }])}
      >
        <Plus className="h-4 w-4" /> Adicionar fase
      </Button>
    </div>
  );
}
