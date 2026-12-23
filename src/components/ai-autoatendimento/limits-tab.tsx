"use client";

// Aba "Regras e limites": o que a IA nunca faz, palavras que passam a conversa para uma pessoa e palavras
// de "parar/sair" que bloqueiam novas mensagens.

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { AgentConfig } from "@/lib/ai-agent/config";
import type { TabProps } from "./types";
import { FieldChips } from "./field-chips";
import { FieldConfirmButton, FieldMoveButtons, FieldReadOnlyNotice, FieldSection, moveItem } from "./field-ui";
import { Tab5RulesBox } from "./tab5-ui";

export function LimitsTab({ config, onChange, canEdit }: TabProps) {
  const disabled = !canEdit;
  const limits = config.limits;
  const [draft, setDraft] = useState("");

  function setLimits(patch: Partial<AgentConfig["limits"]>) {
    onChange({ ...config, limits: { ...limits, ...patch } });
  }
  function addNever() {
    const v = draft.trim();
    if (!v) return;
    setLimits({ never: [...limits.never, v] });
    setDraft("");
  }

  return (
    <div className="space-y-4">
      <FieldReadOnlyNotice canEdit={canEdit} />

      <Tab5RulesBox
        title="Vale sempre, mesmo que alguém apague da lista"
        items={[
          "Nada de diagnóstico ou indicação de tratamento.",
          "Nada de promessa de resultado.",
          "Nada de preço, horário livre, chave PIX ou link de pagamento inventado: só o que está na base de conhecimento.",
          "A Dra. Laisy não é médica: a IA nunca diz que ela é.",
        ]}
      />

      <FieldSection title="A IA nunca..." description="Uma regra por linha, em frases curtas. A IA segue esta lista em toda conversa.">
        {limits.never.length === 0 && <p className="text-sm text-muted-foreground">Nenhuma regra extra.</p>}
        <ul className="space-y-2">
          {limits.never.map((item, i) => (
            <li key={i} className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
              <Input
                value={item}
                disabled={disabled}
                aria-label={`Regra ${i + 1}`}
                className="min-w-0 flex-1 basis-full sm:basis-auto"
                onChange={(e) => setLimits({ never: limits.never.map((x, j) => (j === i ? e.target.value : x)) })}
              />
              <span className="inline-flex shrink-0 items-center">
                <FieldMoveButtons index={i} total={limits.never.length} disabled={disabled} onMove={(a, b) => setLimits({ never: moveItem(limits.never, a, b) })} />
                <FieldConfirmButton
                  question="Remover?"
                  confirmLabel="Remover"
                  size="icon-sm"
                  disabled={disabled}
                  onConfirm={() => setLimits({ never: limits.never.filter((_, j) => j !== i) })}
                >
                  <Trash2 className="h-4 w-4" />
                  <span className="sr-only">Remover regra</span>
                </FieldConfirmButton>
              </span>
            </li>
          ))}
        </ul>
        {!disabled && (
          <div className="flex gap-2">
            <Input
              value={draft}
              placeholder="Ex.: Falar de procedimento que a clínica não faz"
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addNever();
                }
              }}
              aria-label="Nova regra"
            />
            <Button type="button" variant="outline" disabled={!draft.trim()} onClick={addNever}>
              <Plus className="h-4 w-4" /> Adicionar
            </Button>
          </div>
        )}
      </FieldSection>

      <FieldSection
        title="Palavras que a IA nunca escreve"
        description="Valem para todas as linhas (cada linha tem as suas na aba Status). Se a IA escrever uma delas, a resposta não sai sozinha: fica como rascunho para a recepção revisar. Ex.: médica, porque a Dra. Laisy não é médica."
      >
        <FieldChips
          value={limits.forbidden_terms}
          disabled={disabled}
          onChange={(v) => setLimits({ forbidden_terms: v })}
          placeholder="Ex.: médica"
          emptyText="Nenhuma palavra."
          aria-label="Nova palavra que a IA nunca escreve"
        />
      </FieldSection>

      <FieldSection
        title="Palavras que passam a conversa para uma pessoa"
        description="Se a paciente escrever uma destas palavras em qualquer parte da mensagem, a IA para de responder e avisa a equipe. Ex.: reclamação, alergia, falar com atendente."
      >
        <FieldChips
          value={limits.handoff_keywords}
          disabled={disabled}
          onChange={(v) => setLimits({ handoff_keywords: v })}
          placeholder="Ex.: reação"
          emptyText="Nenhuma palavra."
          aria-label="Nova palavra de passagem para uma pessoa"
        />
      </FieldSection>

      <FieldSection
        title="Palavras de parar ou sair"
        description={
          <>
            Quando a paciente pede para sair, ninguém manda mais mensagem automática para ela (nem a IA nem o follow-up). Para contar como pedido de saída, a mensagem
            precisa ser só a palavra, como &quot;parar&quot;, &quot;sair&quot; ou &quot;sair da lista&quot;. Uma frase como &quot;vou parar no caminho&quot; não conta.
          </>
        }
      >
        <FieldChips
          value={limits.optout_keywords}
          disabled={disabled}
          onChange={(v) => setLimits({ optout_keywords: v })}
          placeholder="Ex.: descadastrar"
          emptyText="Nenhuma palavra: ninguém consegue sair pelo WhatsApp."
          aria-label="Nova palavra de parar ou sair"
        />
      </FieldSection>
    </div>
  );
}
