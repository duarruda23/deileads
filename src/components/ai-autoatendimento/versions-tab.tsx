"use client";

// Aba "Versões": histórico de cada vez que alguém salvou a configuração, com volta para uma versão anterior.

import { useState } from "react";
import { toast } from "sonner";
import { RotateCcw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { ConfigVersion, RestoreRequest, RestoreResponse } from "@/lib/ai-agent/api-types";
import { formatDateTime } from "@/lib/format";
import { FieldConfirmButton, FieldReadOnlyNotice, FieldSection } from "./field-ui";

export interface VersionsTabProps {
  versions: ConfigVersion[];
  /** Número da versão atual (0 = nunca salva). */
  version: number;
  canEdit: boolean;
  /** Há alterações não salvas na tela (voltar versão descarta essas alterações). */
  dirty: boolean;
  /** Recarrega a configuração depois de voltar a versão. */
  onRestored: () => void | Promise<void>;
}

export function VersionsTab({ versions, version, canEdit, dirty, onRestored }: VersionsTabProps) {
  const [busy, setBusy] = useState<string | null>(null);

  async function restore(v: ConfigVersion) {
    setBusy(v.id);
    try {
      const body: RestoreRequest = { versionId: v.id };
      const res = await fetch("/api/ai-agent/config/restore", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const json = (await res.json().catch(() => null)) as RestoreResponse | null;
      if (!res.ok || !json || !json.ok) throw new Error((json && !json.ok && json.error) || "Não foi possível voltar a versão.");
      toast.success(`Pronto: a configuração da versão ${v.version} voltou e virou a versão ${json.version}.`);
      await onRestored();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível voltar a versão.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-4">
      <FieldReadOnlyNotice canEdit={canEdit} />
      <FieldSection
        title="Versões"
        description="Cada vez que alguém salva, fica registrada uma versão com quem salvou e quando. Voltar para uma versão antiga cria uma versão nova com aquela configuração; nada se perde."
      >
        {version === 0 && <p className="rounded-md border bg-muted/50 px-3 py-2 text-sm">Ainda não há versão salva; a tela mostra a configuração padrão da Velar.</p>}
        {dirty && versions.length > 0 && (
          <p className="text-xs text-amber-700 dark:text-amber-300">Você tem alterações não salvas. Se voltar uma versão, essas alterações serão descartadas.</p>
        )}
        {versions.length > 0 && (
          <ul className="divide-y rounded-lg border">
            {versions.map((v) => {
              const current = v.version === version;
              return (
                <li key={v.id} className="flex flex-col gap-2 px-3 py-3 sm:flex-row sm:items-center">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">Versão {v.version}</span>
                      {current && <Badge>atual</Badge>}
                      <Badge variant={v.enabled ? "secondary" : "outline"}>{v.enabled ? "IA ligada" : "IA desligada"}</Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {formatDateTime(v.created_at)} · {v.created_by_name ?? "sem nome"}
                    </p>
                    {v.note && <p className="text-sm break-words">{v.note}</p>}
                  </div>
                  {canEdit && !current && (
                    <FieldConfirmButton
                      variant="outline"
                      question={`Voltar para a versão ${v.version}?`}
                      confirmLabel="Voltar"
                      disabled={busy !== null}
                      onConfirm={() => restore(v)}
                    >
                      <RotateCcw className="h-4 w-4" /> {busy === v.id ? "Voltando…" : "Voltar para esta versão"}
                    </FieldConfirmButton>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </FieldSection>
    </div>
  );
}
