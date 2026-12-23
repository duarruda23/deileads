"use client";

// Aba "Status e modo": liga/desliga geral, modo de cada linha, palavras de entrada, regras da linha,
// linha padrão, horário de atendimento da IA e mensagem fora do horário.

import { Info } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { AgentConfig, LineMode, LineSetting } from "@/lib/ai-agent/config";
import type { StatusTabProps } from "./types";
import { FieldChips } from "./field-chips";
import { FieldReadOnlyNotice, FieldRow, FieldSection, FieldSelect } from "./field-ui";
import { cn } from "@/lib/utils";
import { IS_VELAR } from "@/lib/brand";
import { StructureCard } from "./structure-card";

const MODES: { value: LineMode; label: string; help: string }[] = [
  { value: "off", label: "Desligada", help: "A IA não responde nesta linha. A recepção atende tudo." },
  { value: "draft", label: "Rascunho", help: "A IA escreve a resposta e a recepção aprova (ou corrige) cada uma antes de sair." },
  { value: "auto", label: "Automática", help: "A IA responde sozinha. A recepção acompanha e pode assumir a conversa a qualquer momento." },
];

const WEEKDAYS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];

/** 0, 0,5, 1 ... 24 → "8h", "8h30". */
const HOUR_OPTIONS = Array.from({ length: 49 }, (_, i) => i / 2).map((h) => ({ value: String(h), label: hourLabel(h) }));

function hourLabel(h: number) {
  const whole = Math.floor(h);
  const min = Math.round((h - whole) * 60);
  return min ? `${whole}h${String(min).padStart(2, "0")}` : `${whole}h`;
}

export function StatusTab({ config, onChange, canEdit, enabled, onEnabledChange }: StatusTabProps) {
  const disabled = !canEdit;

  function setLine(i: number, patch: Partial<LineSetting>) {
    onChange({ ...config, lines: config.lines.map((l, j) => (j === i ? { ...l, ...patch } : l)) });
  }

  function setDay(day: string, range: [number, number] | null) {
    const days = { ...config.hours.days };
    if (range) days[day] = range;
    else delete days[day];
    onChange({ ...config, hours: { ...config.hours, days } });
  }

  return (
    <div className="space-y-4">
      <FieldReadOnlyNotice canEdit={canEdit} />
      {IS_VELAR && <StructureCard canEdit={canEdit} />}

      <div className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100">
        <Info className="mt-0.5 h-4 w-4 shrink-0" />
        Nesta fase a IA responde só no simulador e no número de teste; o número da clínica não está conectado.
      </div>

      <FieldSection
        title="IA ligada"
        description="Chave geral. Desligada, a IA não responde em nenhuma linha, seja qual for o modo escolhido abaixo."
        actions={
          <label className="flex items-center gap-2 text-sm font-medium">
            <Switch checked={enabled} disabled={disabled} onCheckedChange={(v) => onEnabledChange(Boolean(v))} />
            {enabled ? "Ligada" : "Desligada"}
          </label>
        }
      />

      <FieldSection
        title="Linhas de atendimento"
        description="Cada linha tem o seu modo, as palavras que identificam o assunto da conversa e regras próprias."
      >
        <FieldRow label="Linha padrão" help="Usada quando a primeira mensagem não tem nenhuma das palavras de entrada.">
          <FieldSelect
            aria-label="Linha padrão"
            className="sm:max-w-xs"
            value={config.default_line}
            disabled={disabled}
            onChange={(v) => onChange({ ...config, default_line: v })}
            options={config.lines.map((l) => ({ value: l.key, label: l.label || l.key }))}
          />
        </FieldRow>

        <div className="space-y-3">
          {config.lines.map((line, i) => (
            <LineCard key={line.key} line={line} isDefault={line.key === config.default_line} disabled={disabled} onPatch={(p) => setLine(i, p)} />
          ))}
          {config.lines.length === 0 && <p className="text-sm text-muted-foreground">Nenhuma linha cadastrada.</p>}
        </div>
      </FieldSection>

      <FieldSection title="Horário de atendimento da IA" description="Horário de Recife. Fora dele, a IA não conversa: manda só a mensagem abaixo.">
        <HoursEditor hours={config.hours} disabled={disabled} onDay={setDay} />
        <FieldRow label="Mensagem fora do horário" htmlFor="ooh-msg">
          <Textarea
            id="ooh-msg"
            rows={3}
            value={config.out_of_hours_message}
            disabled={disabled}
            onChange={(e) => onChange({ ...config, out_of_hours_message: e.target.value })}
          />
        </FieldRow>
      </FieldSection>
    </div>
  );
}

function LineCard({ line, isDefault, disabled, onPatch }: { line: LineSetting; isDefault: boolean; disabled: boolean; onPatch: (p: Partial<LineSetting>) => void }) {
  return (
    <div className="space-y-3 rounded-lg border p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Input
          aria-label="Nome da linha"
          className="font-medium sm:max-w-xs"
          value={line.label}
          disabled={disabled}
          onChange={(e) => onPatch({ label: e.target.value })}
        />
        {isDefault && <span className="rounded-full border px-2 py-0.5 text-xs text-muted-foreground">linha padrão</span>}
      </div>

      <div role="radiogroup" aria-label={`Modo da linha ${line.label}`} className="grid gap-2 sm:grid-cols-3">
        {MODES.map((m) => {
          const active = line.mode === m.value;
          return (
            <button
              key={m.value}
              type="button"
              role="radio"
              aria-checked={active}
              disabled={disabled}
              onClick={() => onPatch({ mode: m.value })}
              className={cn(
                "rounded-lg border p-2.5 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-60",
                active ? "border-foreground bg-muted" : "hover:bg-muted/50",
              )}
            >
              <span className="block text-sm font-medium">{m.label}</span>
              <span className="block text-xs text-muted-foreground">{m.help}</span>
            </button>
          );
        })}
      </div>

      <FieldRow
        label="Palavras da origem do lead"
        help="Se o nome da campanha, do anúncio ou do formulário (ou o campo Linha do lead) tiver uma destas palavras, a conversa cai nesta linha. A origem vale antes da mensagem."
      >
        <FieldChips aria-label={`Palavras da origem da linha ${line.label}`} value={line.origin_keywords} disabled={disabled} onChange={(v) => onPatch({ origin_keywords: v })} />
      </FieldRow>

      <FieldRow label="Palavras de entrada" help="Sem origem conhecida: se a primeira mensagem da paciente tiver uma destas palavras ou frases, a conversa cai nesta linha.">
        <FieldChips aria-label={`Palavras de entrada da linha ${line.label}`} value={line.entry_keywords} disabled={disabled} onChange={(v) => onPatch({ entry_keywords: v })} />
      </FieldRow>

      <FieldRow label="Palavras que a IA nunca escreve nesta linha" help="Ex.: Laisy na linha da Clínica. Se a IA escrever, a resposta não sai sozinha: vira rascunho para a recepção.">
        <FieldChips aria-label={`Palavras proibidas da linha ${line.label}`} value={line.forbidden_terms} disabled={disabled} onChange={(v) => onPatch({ forbidden_terms: v })} />
      </FieldRow>

      <FieldRow label="Regras da linha" help="Orientações que valem só para esta linha, em texto corrido.">
        <Textarea rows={3} value={line.rules} disabled={disabled} onChange={(e) => onPatch({ rules: e.target.value })} />
      </FieldRow>
    </div>
  );
}

function HoursEditor({
  hours,
  disabled,
  onDay,
}: {
  hours: AgentConfig["hours"];
  disabled: boolean;
  onDay: (day: string, range: [number, number] | null) => void;
}) {
  return (
    <ul className="divide-y rounded-lg border">
      {WEEKDAYS.map((name, d) => {
        const key = String(d);
        const range = hours.days[key];
        const open = !!range;
        return (
          <li key={key} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2">
            <span className="w-20 text-sm font-medium">{name}</span>
            <label className="flex items-center gap-2 text-sm">
              <Switch checked={open} disabled={disabled} onCheckedChange={(v) => onDay(key, v ? [8, 18] : null)} />
              {open ? "Aberto" : "Fechado"}
            </label>
            {open && (
              <span className="flex items-center gap-2 text-sm">
                <FieldSelect
                  aria-label={`${name}: começa às`}
                  className="w-24"
                  value={String(range[0])}
                  disabled={disabled}
                  options={HOUR_OPTIONS.filter((o) => Number(o.value) < 24)}
                  onChange={(v) => {
                    const a = Number(v);
                    onDay(key, [a, Math.max(range[1], Math.min(24, a + 0.5))]);
                  }}
                />
                até
                <FieldSelect
                  aria-label={`${name}: termina às`}
                  className="w-24"
                  value={String(range[1])}
                  disabled={disabled}
                  options={HOUR_OPTIONS.filter((o) => Number(o.value) > range[0])}
                  onChange={(v) => onDay(key, [range[0], Number(v)])}
                />
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
