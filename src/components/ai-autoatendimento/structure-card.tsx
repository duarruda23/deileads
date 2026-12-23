"use client";

// Cartão da aba Status: mostra o que falta da estrutura combinada na reunião de 22/12 (etapa "Teve interesse, mas
// não agora", funil "Base de recorrência", etiquetas de interesse) e cria com um clique. Nada é apagado.

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { RECURRENCE_PIPELINE, STAGE_NOT_NOW } from "@/lib/ai-agent/config";
import type { StructureResponse } from "@/app/api/ai-agent/structure/route";
import { FieldConfirmButton, FieldSection } from "./field-ui";

export function StructureCard({ canEdit }: { canEdit: boolean }) {
  const [state, setState] = useState<StructureResponse | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/ai-agent/structure", { cache: "no-store" });
      if (res.ok) setState((await res.json()) as StructureResponse);
    } catch {
      // sem conexão: o cartão fica escondido
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function create() {
    setBusy(true);
    try {
      const res = await fetch("/api/ai-agent/structure", { method: "POST" });
      const data = (await res.json()) as StructureResponse;
      setState(data);
      if (data.error) toast.error(data.error);
      else if (data.created?.length) toast.success(`Criado: ${data.created.join("; ")}.`);
      else toast.success("Já estava tudo criado.");
    } catch {
      toast.error("Sem conexão com o servidor. Tente de novo.");
    } finally {
      setBusy(false);
    }
  }

  if (!state) return null;
  const items: string[] = [];
  if (state.missing.notNowStage) items.push(`Etapa "${STAGE_NOT_NOW}" no funil ${state.funnel ?? "padrão"}, antes de Perdido`);
  if (state.missing.recurrencePipeline) items.push(`Funil "${RECURRENCE_PIPELINE}" com as etapas Novo paciente, Retorno ou manutenção e Reativar`);
  if (state.missing.tags.length) items.push(`Etiquetas de interesse: ${state.missing.tags.join(", ")}`);

  return (
    <FieldSection
      title="Estrutura da reunião de 22/12"
      description="Etapa para quem teve interesse mas não agora, funil de recorrência para quem fechou e etiquetas de interesse para filtrar disparos."
    >
      {state.done ? (
        <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
          <CheckCircle2 className="h-4 w-4 text-green-600" /> Tudo criado.
        </p>
      ) : (
        <div className="space-y-3">
          <ul className="list-disc space-y-1 pl-5 text-sm">
            {items.map((i) => (
              <li key={i}>{i}</li>
            ))}
          </ul>
          <FieldConfirmButton
            question="Criar o que falta? Nada existente é apagado ou renomeado; as etapas depois da nova andam uma posição."
            confirmLabel="Criar"
            variant="default"
            disabled={!canEdit || busy}
            onConfirm={() => void create()}
          >
            {busy ? "Criando..." : "Criar o que falta"}
          </FieldConfirmButton>
          {!canEdit && <p className="text-xs text-muted-foreground">Só o dono ou um administrador da conta pode criar.</p>}
        </div>
      )}
      <Button type="button" variant="ghost" size="xs" onClick={() => void load()} disabled={busy}>
        Conferir de novo
      </Button>
    </FieldSection>
  );
}
