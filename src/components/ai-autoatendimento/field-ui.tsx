"use client";

// Peças pequenas reaproveitadas pelas abas da tela "IA de autoatendimento": bloco com título, aviso de
// somente leitura, seletor simples, confirmação inline e botões de subir/descer.

import { useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Bloco com borda, título e texto de ajuda, no padrão das outras telas. */
export function FieldSection({
  title,
  description,
  actions,
  children,
  className,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("space-y-3 rounded-xl border bg-card p-4", className)}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <h2 className="text-base font-medium">{title}</h2>
          {description && <div className="text-sm text-muted-foreground">{description}</div>}
        </div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
      {children}
    </section>
  );
}

/** Aviso mostrado no topo das abas quando a pessoa não pode alterar a IA. */
export function FieldReadOnlyNotice({ canEdit }: { canEdit: boolean }) {
  if (canEdit) return null;
  return (
    <div className="flex items-center gap-2 rounded-md border bg-muted/50 px-3 py-2 text-sm text-muted-foreground">
      <Lock className="h-4 w-4 shrink-0" /> Só dono ou administrador altera a IA.
    </div>
  );
}

/** Rótulo + campo em coluna, com ajuda opcional embaixo. */
export function FieldRow({ label, help, children, htmlFor }: { label: string; help?: ReactNode; children: ReactNode; htmlFor?: string }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="block text-sm font-medium">
        {label}
      </label>
      {children}
      {help && <p className="text-xs text-muted-foreground">{help}</p>}
    </div>
  );
}

/** Seletor nativo (funciona bem no celular). */
export function FieldSelect({
  value,
  onChange,
  options,
  disabled,
  className,
  id,
  "aria-label": ariaLabel,
}: {
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
  disabled?: boolean;
  className?: string;
  id?: string;
  "aria-label"?: string;
}) {
  return (
    <select
      id={id}
      aria-label={ariaLabel}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
      className={cn(
        "h-8 w-full min-w-0 rounded-lg border border-input bg-background px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

/** Botão que pede confirmação na própria linha antes de agir (sem confirm() do navegador). */
export function FieldConfirmButton({
  children,
  question = "Tem certeza?",
  confirmLabel = "Sim",
  onConfirm,
  disabled,
  variant = "ghost",
  size = "sm",
  className,
}: {
  children: ReactNode;
  question?: string;
  confirmLabel?: string;
  onConfirm: () => void;
  disabled?: boolean;
  variant?: "ghost" | "outline" | "destructive" | "secondary" | "default";
  size?: "sm" | "xs" | "default" | "icon-sm";
  className?: string;
}) {
  const [asking, setAsking] = useState(false);
  if (asking) {
    return (
      <span className="inline-flex flex-wrap items-center gap-1 text-xs">
        <span className="text-muted-foreground">{question}</span>
        <Button
          type="button"
          size="xs"
          variant="destructive"
          onClick={() => {
            setAsking(false);
            onConfirm();
          }}
        >
          {confirmLabel}
        </Button>
        <Button type="button" size="xs" variant="ghost" onClick={() => setAsking(false)}>
          Não
        </Button>
      </span>
    );
  }
  return (
    <Button type="button" size={size} variant={variant} disabled={disabled} className={className} onClick={() => setAsking(true)}>
      {children}
    </Button>
  );
}

/** Subir/descer um item de lista. */
export function FieldMoveButtons({
  index,
  total,
  onMove,
  disabled,
}: {
  index: number;
  total: number;
  onMove: (from: number, to: number) => void;
  disabled?: boolean;
}) {
  return (
    <span className="inline-flex">
      <Button type="button" size="icon-sm" variant="ghost" aria-label="Subir" disabled={disabled || index === 0} onClick={() => onMove(index, index - 1)}>
        <ArrowUp className="h-4 w-4" />
      </Button>
      <Button type="button" size="icon-sm" variant="ghost" aria-label="Descer" disabled={disabled || index >= total - 1} onClick={() => onMove(index, index + 1)}>
        <ArrowDown className="h-4 w-4" />
      </Button>
    </span>
  );
}

/** Copia a lista trocando o item de posição. */
export function moveItem<T>(list: T[], from: number, to: number): T[] {
  if (to < 0 || to >= list.length) return list;
  const next = list.slice();
  const [it] = next.splice(from, 1);
  next.splice(to, 0, it);
  return next;
}

/** Id novo para item criado na tela. */
export function newId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

/** Campo numérico inteiro que aceita digitar "-" antes do número (pontos negativos). */
export function FieldNumber({
  value,
  onChange,
  min,
  max,
  disabled,
  className,
  id,
  "aria-label": ariaLabel,
}: {
  value: number;
  onChange: (v: number) => void;
  min: number;
  max: number;
  disabled?: boolean;
  className?: string;
  id?: string;
  "aria-label"?: string;
}) {
  const [text, setText] = useState(String(value));
  const [prev, setPrev] = useState(value);
  if (value !== prev) {
    setPrev(value);
    setText(String(value));
  }
  return (
    <input
      id={id}
      aria-label={ariaLabel}
      type="text"
      inputMode="numeric"
      value={text}
      disabled={disabled}
      onChange={(e) => {
        const raw = e.target.value.replace(/[^\d-]/g, "");
        setText(raw);
        const n = Math.round(Number(raw));
        if (raw.trim() && raw !== "-" && Number.isFinite(n)) {
          const clamped = Math.min(max, Math.max(min, n));
          setPrev(clamped);
          onChange(clamped);
        }
      }}
      onBlur={() => setText(String(value))}
      className={cn(
        "h-8 w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 py-1 text-base tabular-nums outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 md:text-sm",
        className,
      )}
    />
  );
}
