"use client";

// Peças das abas 5 a 9 (Mudança de etapa, Follow-up, Regras e limites, Simulador, Registro):
// seleção múltipla em botões, quadro fixo de cuidados e textos de horas.

import type { ReactNode } from "react";
import { Check, ShieldCheck } from "lucide-react";
import { cn } from "@/lib/utils";

/** Escolha de várias opções em botões que ligam/desligam (etapas, classificações). */
export function Tab5ToggleChips<T extends string>({
  options,
  value,
  onChange,
  disabled,
  emptyHint,
}: {
  options: { value: T; label: string; icon?: ReactNode; disabled?: boolean }[];
  value: T[];
  onChange: (next: T[]) => void;
  disabled?: boolean;
  /** Texto mostrado quando nada está marcado (ex.: "nenhuma marcada = todas"). */
  emptyHint?: string;
}) {
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap gap-1.5">
        {options.map((o) => {
          const on = value.includes(o.value);
          const off = disabled || o.disabled;
          return (
            <button
              key={o.value}
              type="button"
              aria-pressed={on}
              disabled={off}
              onClick={() => onChange(on ? value.filter((v) => v !== o.value) : [...value, o.value])}
              className={cn(
                "inline-flex max-w-full items-center gap-1 rounded-full border px-2.5 py-1 text-xs transition-colors",
                on ? "border-foreground bg-foreground text-background" : "bg-background text-foreground hover:bg-muted",
                off && "cursor-not-allowed opacity-50 hover:bg-transparent",
              )}
            >
              {on ? <Check className="h-3 w-3 shrink-0" /> : o.icon}
              <span className="break-words text-left">{o.label}</span>
            </button>
          );
        })}
      </div>
      {emptyHint && value.length === 0 && <p className="text-xs text-muted-foreground">{emptyHint}</p>}
    </div>
  );
}

/** Quadro fixo com regras que a equipe não altera (cuidados de segurança). */
export function Tab5RulesBox({ title, items }: { title: string; items: ReactNode[] }) {
  return (
    <div className="rounded-xl border bg-muted/40 p-4">
      <div className="mb-2 flex items-center gap-2 text-sm font-medium">
        <ShieldCheck className="h-4 w-4 shrink-0" /> {title}
      </div>
      <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
        {items.map((it, i) => (
          <li key={i}>{it}</li>
        ))}
      </ul>
    </div>
  );
}

/** "6 h", "1 dia e 4 h", "3 dias". */
export function hoursLabel(h: number): string {
  if (!Number.isFinite(h)) return "";
  if (h < 1) return `${Math.round(h * 60)} min`;
  const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1).replace(".", ","));
  if (h < 24) return `${fmt(h)} h`;
  const days = Math.floor(h / 24);
  const rest = Math.round((h - days * 24) * 10) / 10;
  const d = `${days} ${days === 1 ? "dia" : "dias"}`;
  return rest ? `${d} e ${fmt(rest)} h` : d;
}

/** Status do modelo na Meta em português. */
export function templateStatusLabel(status: string | null | undefined): string {
  switch ((status ?? "").toUpperCase()) {
    case "APPROVED":
      return "Aprovado";
    case "PENDING":
    case "IN_APPEAL":
      return "Em análise";
    case "REJECTED":
      return "Recusado";
    case "PAUSED":
      return "Pausado";
    case "DISABLED":
      return "Desativado";
    case "":
      return "Não encontrado";
    default:
      return status ?? "";
  }
}

export const isApproved = (status: string | null | undefined) => (status ?? "").toUpperCase() === "APPROVED";
