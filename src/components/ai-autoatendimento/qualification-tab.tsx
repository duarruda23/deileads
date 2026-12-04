"use client";

// Aba "Qualificação": perguntas que a IA faz, regras de pontuação, faixas (quente, morno, frio), motivos de
// desqualificação e uma prévia que calcula a pontuação ao vivo com respostas de exemplo.

import { useMemo, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  LEAD_CLASS_LABELS,
  PRAZO_LABELS,
  PRAZO_OPTIONS,
  QUALIFICATION_CUSTOM_FIELD,
  QUALIFICATION_FIELDS,
  type LeadClass,
  type Qualification,
  type QualificationField,
  type QualificationQuestion,
  type ScoreCondition,
  type ScoreRule,
} from "@/lib/ai-agent/config";
import { scoreLead, type LeadAnswers } from "@/lib/ai-agent/automation";
import type { TabProps } from "./types";
import { FieldChips } from "./field-chips";
import { FieldConfirmButton, FieldMoveButtons, FieldNumber, FieldReadOnlyNotice, FieldRow, FieldSection, FieldSelect, moveItem, newId } from "./field-ui";

const CONDITIONS: { value: ScoreCondition; label: string }[] = [
  { value: "prazo_igual", label: "Prazo é…" },
  { value: "cidade_em", label: "Cidade está na lista…" },
  { value: "ja_fez", label: "Já fez antes" },
  { value: "conhece_valor", label: "Conhece o valor" },
  { value: "preenchido", label: "Respondeu…" },
];

const FIELD_OPTIONS = QUALIFICATION_FIELDS.map((f) => ({ value: f, label: QUALIFICATION_CUSTOM_FIELD[f] }));
const PRAZO_SELECT = PRAZO_OPTIONS.map((p) => ({ value: p, label: PRAZO_LABELS[p] }));

export const CLASS_BADGE: Record<LeadClass, string> = {
  quente: "bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-100",
  morno: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-100",
  frio: "bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-100",
  desqualificado: "bg-muted text-muted-foreground",
};

export function QualificationTab({ config, onChange, canEdit }: TabProps) {
  const disabled = !canEdit;
  const q = config.qualification;
  const set = (patch: Partial<Qualification>) => onChange({ ...config, qualification: { ...q, ...patch } });

  const usedFields = new Set(q.questions.map((x) => x.field));
  const freeFields = QUALIFICATION_FIELDS.filter((f) => !usedFields.has(f));

  function setQuestion(i: number, patch: Partial<QualificationQuestion>) {
    set({ questions: q.questions.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
  }
  function setRule(i: number, patch: Partial<ScoreRule>) {
    set({ rules: q.rules.map((r, j) => (j === i ? { ...r, ...patch } : r)) });
  }
  function changeCondition(i: number, condition: ScoreCondition) {
    const base: Partial<ScoreRule> = { condition, value: undefined, field: undefined };
    if (condition === "prazo_igual") base.value = "esta_semana";
    if (condition === "ja_fez") base.value = "sim";
    if (condition === "cidade_em") base.value = "";
    if (condition === "preenchido") base.field = "procedimento";
    setRule(i, base);
  }

  return (
    <div className="space-y-4">
      <FieldReadOnlyNotice canEdit={canEdit} />

      <FieldSection
        title="Perguntas"
        description="O que a IA tenta descobrir durante a conversa, sem parecer formulário. Ela pergunta na ordem desta lista."
        actions={
          canEdit &&
          freeFields.length > 0 && (
            <FieldSelect
              aria-label="Adicionar pergunta"
              className="w-56"
              value=""
              onChange={(v) => {
                if (!v) return;
                const f = v as QualificationField;
                set({ questions: [...q.questions, { field: f, label: QUALIFICATION_CUSTOM_FIELD[f], hint: "", required: false }] });
              }}
              options={[{ value: "", label: "+ Adicionar pergunta" }, ...freeFields.map((f) => ({ value: f, label: QUALIFICATION_CUSTOM_FIELD[f] }))]}
            />
          )
        }
      >
        <ul className="space-y-3">
          {q.questions.map((qu, i) => (
            <li key={qu.field} className="space-y-3 rounded-lg border p-3">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="outline">Campo do lead: {QUALIFICATION_CUSTOM_FIELD[qu.field]}</Badge>
                <label className="flex items-center gap-2 text-sm">
                  <Switch checked={qu.required} disabled={disabled} onCheckedChange={(v) => setQuestion(i, { required: Boolean(v) })} />
                  Obrigatória para &quot;qualificação completa&quot;
                </label>
                {canEdit && (
                  <span className="ml-auto inline-flex items-center">
                    <FieldMoveButtons index={i} total={q.questions.length} onMove={(a, b) => set({ questions: moveItem(q.questions, a, b) })} />
                    <FieldConfirmButton question="Tirar esta pergunta?" confirmLabel="Tirar" onConfirm={() => set({ questions: q.questions.filter((_, j) => j !== i) })}>
                      <Trash2 className="h-4 w-4" />
                    </FieldConfirmButton>
                  </span>
                )}
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <FieldRow label="Como aparece">
                  <Input value={qu.label} disabled={disabled} onChange={(e) => setQuestion(i, { label: e.target.value })} />
                </FieldRow>
                <FieldRow label="Orientação para a IA">
                  <Input value={qu.hint} disabled={disabled} placeholder="Ex.: pergunte com naturalidade" onChange={(e) => setQuestion(i, { hint: e.target.value })} />
                </FieldRow>
              </div>
            </li>
          ))}
          {q.questions.length === 0 && <li className="text-sm text-muted-foreground">Nenhuma pergunta.</li>}
        </ul>
        <p className="text-xs text-muted-foreground">
          Onde fica gravado: cada resposta vai para um campo personalizado do lead com o nome mostrado na etiqueta (por exemplo, &quot;{QUALIFICATION_CUSTOM_FIELD.prazo}&quot;). A recepção vê esses campos na ficha do lead.
        </p>
      </FieldSection>

      <FieldSection
        title="Pontuação"
        description="Cada regra que bate soma (ou tira, se for negativa) os pontos ao lead. A soma decide se ele é quente, morno ou frio."
        actions={
          canEdit && (
            <Button
              type="button"
              size="sm"
              onClick={() => set({ rules: [...q.rules, { id: newId("r"), label: "", condition: "conhece_valor", points: 1 }] })}
            >
              <Plus className="h-4 w-4" /> Nova regra
            </Button>
          )
        }
      >
        <ul className="space-y-3">
          {q.rules.map((r, i) => (
            <li key={r.id} className="space-y-3 rounded-lg border p-3">
              <div className="grid gap-3 sm:grid-cols-[2fr_1.5fr_2fr_6rem]">
                <FieldRow label="Nome da regra">
                  <Input value={r.label} disabled={disabled} placeholder="Ex.: Quer fazer esta semana" onChange={(e) => setRule(i, { label: e.target.value })} />
                </FieldRow>
                <FieldRow label="Quando">
                  <FieldSelect value={r.condition} disabled={disabled} options={CONDITIONS} onChange={(v) => changeCondition(i, v as ScoreCondition)} />
                </FieldRow>
                <FieldRow label="Valor">
                  <RuleValue rule={r} disabled={disabled} onPatch={(p) => setRule(i, p)} />
                </FieldRow>
                <FieldRow label="Pontos">
                  <FieldNumber min={-20} max={20} value={r.points} disabled={disabled} onChange={(v) => setRule(i, { points: v })} />
                </FieldRow>
              </div>
              {canEdit && (
                <div className="flex justify-end">
                  <FieldConfirmButton question="Apagar esta regra?" confirmLabel="Apagar" onConfirm={() => set({ rules: q.rules.filter((_, j) => j !== i) })}>
                    <Trash2 className="h-4 w-4" /> Remover
                  </FieldConfirmButton>
                </div>
              )}
            </li>
          ))}
          {q.rules.length === 0 && <li className="text-sm text-muted-foreground">Nenhuma regra: todo lead fica com 0 ponto.</li>}
        </ul>
      </FieldSection>

      <FieldSection title="Faixas" description="Com quantos pontos o lead entra em cada faixa.">
        <div className="grid gap-3 sm:grid-cols-3">
          <FieldRow label="Quente: a partir de">
            <FieldNumber min={-50} max={100} value={q.thresholds.quente} disabled={disabled} onChange={(v) => set({ thresholds: { ...q.thresholds, quente: v } })} />
          </FieldRow>
          <FieldRow label="Morno: a partir de">
            <FieldNumber min={-50} max={100} value={q.thresholds.morno} disabled={disabled} onChange={(v) => set({ thresholds: { ...q.thresholds, morno: v } })} />
          </FieldRow>
          <div className="flex items-end pb-2 text-sm text-muted-foreground">Abaixo de {q.thresholds.morno} pontos: Frio.</div>
        </div>
        {q.thresholds.morno > q.thresholds.quente && <p className="text-sm text-destructive">O número do Morno precisa ser menor que o do Quente.</p>}
      </FieldSection>

      <FieldSection
        title="Motivos de desqualificação"
        description="Quando a conversa mostra um destes motivos, a IA marca o lead como desqualificado. O motivo vai como motivo de perda."
      >
        <FieldChips
          aria-label="Novo motivo"
          placeholder="Ex.: Fora da área de atendimento"
          value={q.disqualify_reasons}
          disabled={disabled}
          onChange={(v) => set({ disqualify_reasons: v })}
        />
      </FieldSection>

      <ScorePreview q={q} />
    </div>
  );
}

function RuleValue({ rule, disabled, onPatch }: { rule: ScoreRule; disabled: boolean; onPatch: (p: Partial<ScoreRule>) => void }) {
  switch (rule.condition) {
    case "prazo_igual":
      return <FieldSelect value={rule.value ?? "esta_semana"} disabled={disabled} options={PRAZO_SELECT} onChange={(v) => onPatch({ value: v })} />;
    case "ja_fez":
      return (
        <FieldSelect
          value={rule.value ?? "sim"}
          disabled={disabled}
          options={[
            { value: "sim", label: "Sim, já fez" },
            { value: "nao", label: "Não, nunca fez" },
          ]}
          onChange={(v) => onPatch({ value: v })}
        />
      );
    case "preenchido":
      return <FieldSelect value={rule.field ?? "procedimento"} disabled={disabled} options={FIELD_OPTIONS} onChange={(v) => onPatch({ field: v as QualificationField })} />;
    case "cidade_em":
      return (
        <Input
          value={rule.value ?? ""}
          disabled={disabled}
          placeholder="Cidades separadas por vírgula"
          onChange={(e) => onPatch({ value: e.target.value })}
        />
      );
    case "conhece_valor":
      return <p className="pt-1.5 text-xs text-muted-foreground">Basta a paciente dizer quanto pensa investir ou que já sabe o valor.</p>;
  }
}

/** Prévia: respostas de exemplo e o resultado calculado na hora, com as regras da tela (mesmo sem salvar). */
function ScorePreview({ q }: { q: Qualification }) {
  const [a, setA] = useState<LeadAnswers>({ procedimento: "Botox", cidade: "Caruaru", prazo: "este_mes", ja_fez: null, investimento: "", preferencia_agenda: "" });
  const result = useMemo(() => scoreLead(a, q), [a, q]);
  const set = (patch: Partial<LeadAnswers>) => setA((prev) => ({ ...prev, ...patch }));

  return (
    <FieldSection title="Prévia da pontuação" description="Teste respostas de exemplo e veja na hora quantos pontos o lead faz e em que faixa cai. Nada é gravado.">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <FieldRow label={QUALIFICATION_CUSTOM_FIELD.procedimento}>
          <Input value={a.procedimento ?? ""} onChange={(e) => set({ procedimento: e.target.value })} />
        </FieldRow>
        <FieldRow label={QUALIFICATION_CUSTOM_FIELD.cidade}>
          <Input value={a.cidade ?? ""} onChange={(e) => set({ cidade: e.target.value })} />
        </FieldRow>
        <FieldRow label={QUALIFICATION_CUSTOM_FIELD.prazo}>
          <FieldSelect value={a.prazo ?? ""} options={[{ value: "", label: "Não respondeu" }, ...PRAZO_SELECT]} onChange={(v) => set({ prazo: v || null })} />
        </FieldRow>
        <FieldRow label={QUALIFICATION_CUSTOM_FIELD.ja_fez}>
          <FieldSelect
            value={a.ja_fez === true ? "sim" : a.ja_fez === false ? "nao" : ""}
            options={[
              { value: "", label: "Não respondeu" },
              { value: "sim", label: "Sim" },
              { value: "nao", label: "Não" },
            ]}
            onChange={(v) => set({ ja_fez: v === "sim" ? true : v === "nao" ? false : null })}
          />
        </FieldRow>
        <FieldRow label={QUALIFICATION_CUSTOM_FIELD.investimento}>
          <Input value={a.investimento ?? ""} placeholder="Ex.: já sei o valor" onChange={(e) => set({ investimento: e.target.value })} />
        </FieldRow>
        <FieldRow label={QUALIFICATION_CUSTOM_FIELD.preferencia_agenda}>
          <Input value={a.preferencia_agenda ?? ""} placeholder="Ex.: sexta à tarde" onChange={(e) => set({ preferencia_agenda: e.target.value })} />
        </FieldRow>
        <FieldRow label="Desqualificado por">
          <FieldSelect
            value={a.desqualificado ?? ""}
            options={[{ value: "", label: "Nenhum motivo" }, ...q.disqualify_reasons.map((r) => ({ value: r, label: r }))]}
            onChange={(v) => set({ desqualificado: v || null })}
          />
        </FieldRow>
      </div>

      <div className="space-y-2 rounded-lg border bg-muted/40 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-2xl font-semibold tabular-nums">{result.score}</span>
          <span className="text-sm text-muted-foreground">{Math.abs(result.score) === 1 ? "ponto" : "pontos"}</span>
          <Badge className={CLASS_BADGE[result.klass]}>{LEAD_CLASS_LABELS[result.klass]}</Badge>
          <Badge variant="outline">{result.complete ? "Qualificação completa" : "Qualificação incompleta"}</Badge>
        </div>
        {result.matched.length > 0 ? (
          <ul className="space-y-0.5 text-sm">
            {result.matched.map((m, i) => (
              <li key={i}>
                {m.points > 0 ? "+" : ""}
                {m.points} · {m.label || "regra sem nome"}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">Nenhuma regra bateu.</p>
        )}
        {result.missing.length > 0 && (
          <p className="text-xs text-muted-foreground">Falta responder: {result.missing.map((f) => QUALIFICATION_CUSTOM_FIELD[f]).join(", ")}.</p>
        )}
        {result.disqualifiedReason && <p className="text-xs text-muted-foreground">Desqualificado: {result.disqualifiedReason}.</p>}
      </div>
    </FieldSection>
  );
}
