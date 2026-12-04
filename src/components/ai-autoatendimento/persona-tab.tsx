"use client";

// Aba "Persona": nome da atendente virtual, tom de voz, como se apresenta e instruções gerais.

import { Info } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { AgentConfig } from "@/lib/ai-agent/config";
import type { TabProps } from "./types";
import { FieldReadOnlyNotice, FieldRow, FieldSection } from "./field-ui";

export function PersonaTab({ config, onChange, canEdit }: TabProps) {
  const disabled = !canEdit;
  const p = config.persona;
  const set = (patch: Partial<AgentConfig["persona"]>) => onChange({ ...config, persona: { ...p, ...patch } });

  return (
    <div className="space-y-4">
      <FieldReadOnlyNotice canEdit={canEdit} />

      <div className="flex items-start gap-2 rounded-md border bg-muted/50 px-3 py-2 text-sm">
        <Info className="mt-0.5 h-4 w-4 shrink-0" />
        Lembrete: a Dra. Laisy é especialista em harmonização facial e skincare. Ela não é médica, e a IA nunca deve dizer que é.
      </div>

      <FieldSection title="Quem atende" description="Como a IA se chama e como se apresenta para a paciente.">
        <div className="grid gap-3 sm:grid-cols-2">
          <FieldRow label="Nome" htmlFor="persona-name" help="Ex.: Lizie">
            <Input id="persona-name" value={p.name} disabled={disabled} onChange={(e) => set({ name: e.target.value })} />
          </FieldRow>
          <FieldRow label="Como se apresenta" htmlFor="persona-presentation" help={`Aparece na apresentação: "Oi, aqui é a ${p.name || "Lizie"}, ${p.presentation || "..."}".`}>
            <Input id="persona-presentation" value={p.presentation} disabled={disabled} onChange={(e) => set({ presentation: e.target.value })} />
          </FieldRow>
        </div>
        <FieldRow label="Tom de voz" htmlFor="persona-tone" help="Jeito de escrever: formal ou leve, tamanho das mensagens, se termina com pergunta.">
          <Textarea id="persona-tone" rows={3} value={p.tone} disabled={disabled} onChange={(e) => set({ tone: e.target.value })} />
        </FieldRow>
      </FieldSection>

      <FieldSection
        title="Instruções gerais"
        description="Tudo o que a IA precisa saber sobre a clínica e sobre como conduzir a conversa. Escreva como se estivesse treinando uma pessoa nova na recepção."
      >
        <Textarea
          aria-label="Instruções gerais"
          rows={14}
          className="min-h-64"
          value={p.instructions}
          disabled={disabled}
          onChange={(e) => set({ instructions: e.target.value })}
        />
        <p className="text-xs text-muted-foreground">Preços, endereço e horários ficam melhor na aba Base de conhecimento, um item por assunto.</p>
      </FieldSection>
    </div>
  );
}
