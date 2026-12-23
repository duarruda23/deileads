"use client";

// Aba "Mudança de etapa": quando a IA move o lead no funil e para onde. Mostra o funil, as etapas da recepção
// (protegidas, com cadeado) e as regras em frases simples. A IA nunca move para etapa protegida.

import { useMemo } from "react";
import { AlertTriangle, Lock, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  ALWAYS_PROTECTED_STAGES,
  LEAD_CLASS_LABELS,
  STAGE_EVENTS,
  type LeadClass,
  type StageEvent,
  type StageRule,
} from "@/lib/ai-agent/config";
import { describeEvent } from "@/lib/ai-agent/automation";
import type { TabProps } from "./types";
import { FieldConfirmButton, FieldReadOnlyNotice, FieldRow, FieldSection, FieldSelect, newId } from "./field-ui";
import { Tab5RulesBox, Tab5ToggleChips } from "./tab5-ui";

const fold = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim();

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const EVENT_HELP: Record<StageEvent, string> = {
  primeira_resposta: "Assim que a IA responde o lead pela primeira vez.",
  qualificado: "Quando a IA tem todas as respostas obrigatórias da aba Qualificação.",
  preferencia_agenda: "Quando a paciente diz o melhor dia e turno para a avaliação.",
  desqualificado: "Quando a IA marca um motivo de desqualificação (fora da área, menor de idade...).",
  parou_de_responder: "Quando sai a primeira mensagem da fase marcada na cadência de reengajamento (a fase mensal, depois de 30 dias sem resposta).",
  followup_encerrado: "Quando a última mensagem de follow-up vai e a paciente não responde.",
  pediu_para_sair: "Quando a paciente pede para não receber mais mensagens (parar, sair...). Perdido é para quem bloqueou ou disse que não quer.",
};

/** Classificações que fazem sentido como condição (desqualificado tem regra própria). */
const RULE_CLASSES: LeadClass[] = ["quente", "morno", "frio"];

export function StageRulesTab({ config, onChange, canEdit, stages }: TabProps) {
  const disabled = !canEdit;

  const isFixed = (s: string) => ALWAYS_PROTECTED_STAGES.some((p) => fold(p) === fold(s));
  const isProtected = (s: string) => isFixed(s) || config.protected_stages.some((p) => fold(p) === fold(s));
  const inFunnel = (s: string) => stages.some((x) => fold(x) === fold(s));

  // Etapas mostradas na lista de protegidas: as do funil + as protegidas que não estão no funil.
  const allStages = useMemo(() => {
    const extra = [...ALWAYS_PROTECTED_STAGES, ...config.protected_stages].filter((p) => !stages.some((s) => fold(s) === fold(p)));
    return [...stages, ...Array.from(new Set(extra))];
  }, [stages, config.protected_stages]);

  const openStages = stages.filter((s) => !isProtected(s));

  function setRule(index: number, patch: Partial<StageRule>) {
    onChange({ ...config, stage_rules: config.stage_rules.map((r, i) => (i === index ? { ...r, ...patch } : r)) });
  }
  function removeRule(index: number) {
    onChange({ ...config, stage_rules: config.stage_rules.filter((_, i) => i !== index) });
  }
  function addRule() {
    const rule: StageRule = { id: newId("s"), event: "primeira_resposta", enabled: true, to_stage: "", from_stages: [] };
    onChange({ ...config, stage_rules: [...config.stage_rules, rule] });
  }
  function setProtected(stage: string, on: boolean) {
    if (isFixed(stage)) return;
    const rest = config.protected_stages.filter((p) => fold(p) !== fold(stage));
    const next = on ? [...rest, stage] : rest;
    onChange({ ...config, protected_stages: Array.from(new Set([...ALWAYS_PROTECTED_STAGES, ...next])) });
  }

  return (
    <div className="space-y-4">
      <FieldReadOnlyNotice canEdit={canEdit} />

      <FieldSection
        title="Funil e etapas da recepção"
        description="Etapas com cadeado são da recepção: a IA nunca coloca um lead nelas. Marque outras etapas que também devem ficar só com a equipe."
      >
        {stages.length === 0 && <p className="text-sm text-muted-foreground">Não encontramos o funil padrão da conta.</p>}
        <ol className="flex flex-wrap gap-1.5">
          {allStages.map((s, i) => {
            const fixed = isFixed(s);
            const prot = isProtected(s);
            return (
              <li key={s} className="max-w-full">
                <button
                  type="button"
                  disabled={disabled || fixed}
                  aria-pressed={prot}
                  title={fixed ? "Etapa fixa da recepção: não dá para desmarcar." : prot ? "Clique para a IA poder usar esta etapa." : "Clique para proteger esta etapa."}
                  onClick={() => setProtected(s, !prot)}
                  className={
                    "inline-flex max-w-full items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs transition-colors disabled:cursor-not-allowed " +
                    (prot ? "border-foreground/30 bg-muted text-foreground" : "bg-background hover:bg-muted") +
                    (disabled && !fixed ? " opacity-60" : "")
                  }
                >
                  {inFunnel(s) && <span className="text-muted-foreground">{i + 1}.</span>}
                  {prot && <Lock className="h-3 w-3 shrink-0" />}
                  <span className="break-words text-left">{s}</span>
                  {!inFunnel(s) && <span className="text-muted-foreground">(fora do funil)</span>}
                </button>
              </li>
            );
          })}
        </ol>
        <p className="text-xs text-muted-foreground">
          Fixas: {ALWAYS_PROTECTED_STAGES.join(", ")}. As outras você marca e desmarca clicando.
        </p>
      </FieldSection>

      <FieldSection
        title="Onde a IA para de atender"
        description="Nestas etapas a IA não responde e não manda follow-up: quem atende é a equipe. Combinado na reunião de 22/12: a IA atende até Compareceu."
      >
        <FieldRow label="Etapas da equipe">
          <Tab5ToggleChips
            options={[...stages, ...config.human_stages.filter((h) => !inFunnel(h))].map((s) => ({ value: s, label: inFunnel(s) ? s : `${s} (fora do funil)` }))}
            value={config.human_stages}
            disabled={disabled}
            onChange={(v) => onChange({ ...config, human_stages: v })}
            emptyHint="Nenhuma marcada: a IA atende em qualquer etapa."
          />
        </FieldRow>
        <FieldRow label="Funis inteiros da equipe" help="Nomes separados por vírgula. Lead num destes funis nunca é atendido pela IA.">
          <Input
            value={config.human_pipelines.join(", ")}
            disabled={disabled}
            onChange={(e) =>
              onChange({
                ...config,
                human_pipelines: e.target.value
                  .split(",")
                  .map((x) => x.trim())
                  .filter(Boolean),
              })
            }
          />
        </FieldRow>
      </FieldSection>

      <FieldSection
        title="Base de recorrência"
        description="Quando alguém da equipe move um lead para a etapa abaixo, o paciente ganha um card no funil de recorrência. O card original continua na etapa, para o resultado de vendas não mudar."
      >
        <label className="inline-flex items-center gap-2 text-sm">
          <Switch checked={config.recurrence.enabled} disabled={disabled} onCheckedChange={(v) => onChange({ ...config, recurrence: { ...config.recurrence, enabled: v } })} />
          {config.recurrence.enabled ? "Ligada" : "Desligada"}
        </label>
        <div className="grid gap-3 sm:grid-cols-3">
          <FieldRow label="Quando o lead for para">
            <FieldSelect
              aria-label="Etapa que leva para a recorrência"
              value={config.recurrence.trigger_stage}
              disabled={disabled}
              onChange={(v) => onChange({ ...config, recurrence: { ...config.recurrence, trigger_stage: v } })}
              options={[
                ...stages.map((s) => ({ value: s, label: s })),
                ...(inFunnel(config.recurrence.trigger_stage) ? [] : [{ value: config.recurrence.trigger_stage, label: `${config.recurrence.trigger_stage} (fora do funil)` }]),
              ]}
            />
          </FieldRow>
          <FieldRow label="Funil de destino">
            <Input value={config.recurrence.pipeline} disabled={disabled} onChange={(e) => onChange({ ...config, recurrence: { ...config.recurrence, pipeline: e.target.value } })} />
          </FieldRow>
          <FieldRow label="Etapa de destino" help="Em branco: primeira etapa do funil.">
            <Input
              value={config.recurrence.stage}
              disabled={disabled}
              placeholder="Primeira etapa"
              onChange={(e) => onChange({ ...config, recurrence: { ...config.recurrence, stage: e.target.value } })}
            />
          </FieldRow>
        </div>
      </FieldSection>

      <Tab5RulesBox
        title="Cuidados que valem sempre"
        items={[
          `A IA nunca move um lead para ${ALWAYS_PROTECTED_STAGES.slice(0, -1).join(", ")} ou ${ALWAYS_PROTECTED_STAGES.at(-1)}, nem para as etapas marcadas com cadeado.`,
          "Se uma pessoa da equipe moveu o lead, a IA não mexe mais nele.",
          "Toda mudança fica no histórico do lead como \"feito pela IA\" e pode ser desfeita na aba Registro.",
        ]}
      />

      <FieldSection
        title="Regras de mudança de etapa"
        description="Se mais de uma regra servir para o mesmo acontecimento, vale a primeira da lista."
        actions={
          <Button type="button" variant="outline" size="sm" disabled={disabled} onClick={addRule}>
            <Plus className="h-4 w-4" /> Adicionar regra
          </Button>
        }
      >
        {config.stage_rules.length === 0 && <p className="text-sm text-muted-foreground">Nenhuma regra. A IA não muda a etapa de nenhum lead.</p>}
        <div className="space-y-3">
          {config.stage_rules.map((rule, index) => {
            const toOptions = [
              { value: "", label: "Escolha a etapa" },
              ...openStages.map((s) => ({ value: s, label: s })),
              ...(rule.to_stage && !openStages.some((s) => fold(s) === fold(rule.to_stage))
                ? [{ value: rule.to_stage, label: `${rule.to_stage} (não disponível)` }]
                : []),
            ];
            const fromOptions = [
              ...openStages.map((s) => ({ value: s, label: s })),
              ...rule.from_stages.filter((s) => !openStages.some((o) => fold(o) === fold(s))).map((s) => ({ value: s, label: `${s} (não disponível)` })),
            ];
            const warnings: string[] = [];
            if (rule.enabled) {
              if (!rule.to_stage) warnings.push("Escolha para qual etapa o lead vai.");
              else if (isProtected(rule.to_stage)) warnings.push(`"${rule.to_stage}" é etapa da recepção: esta regra nunca vai mover ninguém.`);
              else if (stages.length && !inFunnel(rule.to_stage)) warnings.push(`A etapa "${rule.to_stage}" não existe no funil.`);
            }
            const isLoss = /perd/.test(fold(rule.to_stage)) || rule.event === "desqualificado" || rule.event === "pediu_para_sair";
            const showClasses = rule.event !== "desqualificado";
            const sentence = [
              `Quando: ${describeEvent(rule.event)}`,
              rule.from_stages.length ? `e o lead estiver em ${rule.from_stages.join(" ou ")}` : "e o lead estiver em qualquer etapa",
              showClasses && rule.classes?.length ? `e for ${rule.classes.map((c) => LEAD_CLASS_LABELS[c].toLowerCase()).join(" ou ")}` : null,
              `mover para ${rule.to_stage || "..."}`,
            ]
              .filter(Boolean)
              .join(", ");

            return (
              <div key={rule.id} className={"space-y-3 rounded-lg border p-3 " + (rule.enabled ? "" : "bg-muted/30")}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-2 text-sm font-medium">
                    <Switch checked={rule.enabled} disabled={disabled} onCheckedChange={(v) => setRule(index, { enabled: v })} />
                    {rule.enabled ? "Ligada" : "Desligada"}
                  </label>
                  <FieldConfirmButton question="Remover esta regra?" confirmLabel="Remover" disabled={disabled} onConfirm={() => removeRule(index)}>
                    <Trash2 className="h-4 w-4" /> Remover
                  </FieldConfirmButton>
                </div>
                <p className="text-sm text-muted-foreground">{cap(sentence)}.</p>

                <div className="grid gap-3 sm:grid-cols-2">
                  <FieldRow label="Quando" help={EVENT_HELP[rule.event]}>
                    <FieldSelect
                      aria-label="Quando"
                      value={rule.event}
                      disabled={disabled}
                      onChange={(v) => setRule(index, { event: v as StageEvent })}
                      options={STAGE_EVENTS.map((e) => ({ value: e, label: cap(describeEvent(e)) }))}
                    />
                  </FieldRow>
                  <FieldRow label="Mover para" help="Etapas com cadeado não aparecem aqui.">
                    <FieldSelect aria-label="Mover para" value={rule.to_stage} disabled={disabled} onChange={(v) => setRule(index, { to_stage: v })} options={toOptions} />
                  </FieldRow>
                </div>

                <FieldRow label="E o lead estiver em">
                  <Tab5ToggleChips
                    options={fromOptions}
                    value={rule.from_stages}
                    disabled={disabled}
                    onChange={(v) => setRule(index, { from_stages: v })}
                    emptyHint="Nenhuma marcada: vale para qualquer etapa (menos as da recepção)."
                  />
                </FieldRow>

                {showClasses && (
                  <FieldRow label="E for">
                    <Tab5ToggleChips
                      options={RULE_CLASSES.map((c) => ({ value: c, label: LEAD_CLASS_LABELS[c] }))}
                      value={rule.classes ?? []}
                      disabled={disabled}
                      onChange={(v) => setRule(index, { classes: v.length ? v : undefined })}
                      emptyHint="Nenhuma marcada: vale para qualquer classificação."
                    />
                  </FieldRow>
                )}

                <div className="grid gap-3 sm:grid-cols-2">
                  <FieldRow label="Criar tarefa para a recepção (opcional)" help="Ex.: Confirmar o horário da avaliação no Clinicorp.">
                    <Input
                      value={rule.create_task ?? ""}
                      disabled={disabled}
                      placeholder="Sem tarefa"
                      onChange={(e) => setRule(index, { create_task: e.target.value || undefined })}
                    />
                  </FieldRow>
                  {isLoss && (
                    <FieldRow
                      label="Motivo de perda"
                      help={rule.event === "desqualificado" ? "Em branco: usa o motivo que a IA marcou (fora da área, menor de idade...)." : "Aparece no lead quando ele vai para Perdido."}
                    >
                      <Input
                        value={rule.loss_reason ?? ""}
                        disabled={disabled}
                        placeholder={rule.event === "desqualificado" ? "Motivo marcado pela IA" : "Ex.: Sem resposta"}
                        onChange={(e) => setRule(index, { loss_reason: e.target.value })}
                      />
                    </FieldRow>
                  )}
                </div>

                {warnings.map((w) => (
                  <p key={w} className="flex items-start gap-1.5 text-xs text-amber-700">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {w}
                  </p>
                ))}
              </div>
            );
          })}
        </div>
      </FieldSection>
    </div>
  );
}
