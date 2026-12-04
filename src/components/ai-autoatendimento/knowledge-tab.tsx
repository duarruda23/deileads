"use client";

// Aba "Base de conhecimento": o que a IA sabe sobre a clínica (procedimentos, preços, endereço, horário,
// pagamento, perguntas frequentes). Cada item vale para todas as linhas ou para uma linha só.

import { useMemo, useState } from "react";
import { Info, Plus, Search, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { KnowledgeItem } from "@/lib/ai-agent/config";
import type { TabProps } from "./types";
import { FieldConfirmButton, FieldReadOnlyNotice, FieldRow, FieldSection, FieldSelect, newId } from "./field-ui";

export const KNOWLEDGE_CATEGORIES: { value: string; label: string }[] = [
  { value: "procedimento", label: "Procedimento" },
  { value: "preco", label: "Preço" },
  { value: "endereco", label: "Endereço" },
  { value: "horario", label: "Horário" },
  { value: "pagamento", label: "Pagamento" },
  { value: "faq", label: "Pergunta frequente" },
  { value: "outro", label: "Outro" },
];
const CATEGORY_LABEL = Object.fromEntries(KNOWLEDGE_CATEGORIES.map((c) => [c.value, c.label]));

const ALL = "__todas__";

const fold = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");

/** Linha da Dra. Laisy (não passa preço de procedimento). */
function isLaisyLine(key: string, label: string) {
  return fold(`${key} ${label}`).includes("laisy");
}

export function KnowledgeTab({ config, onChange, canEdit }: TabProps) {
  const disabled = !canEdit;
  const [category, setCategory] = useState(ALL);
  const [line, setLine] = useState(ALL);
  const [query, setQuery] = useState("");

  const lineLabel = useMemo(() => Object.fromEntries(config.lines.map((l) => [l.key, l.label || l.key])), [config.lines]);
  const laisy = config.lines.find((l) => isLaisyLine(l.key, l.label));

  const visible = useMemo(() => {
    const q = fold(query.trim());
    return config.knowledge
      .map((item, index) => ({ item, index }))
      .filter(({ item }) => category === ALL || item.category === category)
      .filter(({ item }) => line === ALL || item.line === line || (line !== "" && item.line === ""))
      .filter(({ item }) => !q || fold(`${item.title} ${item.content}`).includes(q));
  }, [config.knowledge, category, line, query]);

  function setItem(index: number, patch: Partial<KnowledgeItem>) {
    onChange({ ...config, knowledge: config.knowledge.map((k, i) => (i === index ? { ...k, ...patch } : k)) });
  }
  function remove(index: number) {
    onChange({ ...config, knowledge: config.knowledge.filter((_, i) => i !== index) });
  }
  function add() {
    const item: KnowledgeItem = {
      id: newId("k"),
      category: category === ALL ? "outro" : category,
      title: "",
      content: "",
      line: line === ALL ? "" : line,
      can_quote_price: false,
    };
    setQuery("");
    onChange({ ...config, knowledge: [item, ...config.knowledge] });
  }

  const lineOptions = [{ value: "", label: "Todas as linhas" }, ...config.lines.map((l) => ({ value: l.key, label: l.label || l.key }))];

  return (
    <div className="space-y-4">
      <FieldReadOnlyNotice canEdit={canEdit} />

      {laisy && (
        <div className="flex items-start gap-2 rounded-md border bg-muted/50 px-3 py-2 text-sm">
          <Info className="mt-0.5 h-4 w-4 shrink-0" />
          A linha {laisy.label} não passa preço de procedimento: a IA conduz para a Consulta de Avaliação, onde o plano e o valor são definidos.
        </div>
      )}

      <FieldSection
        title="Base de conhecimento"
        description="A IA só responde com o que estiver aqui ou nas instruções. Um assunto por item. Se algo ainda não foi confirmado, escreva &quot;a confirmar&quot; no texto."
        actions={
          canEdit && (
            <Button type="button" size="sm" onClick={add}>
              <Plus className="h-4 w-4" /> Novo item
            </Button>
          )
        }
      >
        <div className="grid gap-2 sm:grid-cols-[1fr_1fr_2fr]">
          <FieldSelect aria-label="Filtrar por categoria" value={category} onChange={setCategory} options={[{ value: ALL, label: "Todas as categorias" }, ...KNOWLEDGE_CATEGORIES]} />
          <FieldSelect
            aria-label="Filtrar por linha"
            value={line}
            onChange={setLine}
            options={[{ value: ALL, label: "Qualquer linha" }, { value: "", label: "Só itens de todas as linhas" }, ...config.lines.map((l) => ({ value: l.key, label: `Linha ${l.label || l.key}` }))]}
          />
          <div className="relative">
            <Search className="pointer-events-none absolute top-2 left-2.5 h-4 w-4 text-muted-foreground" />
            <Input aria-label="Buscar" placeholder="Buscar no título ou no texto" className="pl-8" value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          {visible.length} de {config.knowledge.length} itens
        </p>

        <ul className="space-y-3">
          {visible.length === 0 && <li className="text-sm text-muted-foreground">Nenhum item com esses filtros.</li>}
          {visible.map(({ item, index }) => {
            const pending = item.category === "preco" && fold(item.content).includes("a confirmar");
            const laisyPrice = !!item.line && isLaisyLine(item.line, lineLabel[item.line] ?? "") && item.can_quote_price && item.category === "preco";
            return (
              <li key={item.id} className="space-y-3 rounded-lg border p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="outline">{CATEGORY_LABEL[item.category] ?? item.category}</Badge>
                  <Badge variant="secondary">{item.line ? `Linha ${lineLabel[item.line] ?? item.line}` : "Todas as linhas"}</Badge>
                  {pending && <Badge className="bg-amber-100 text-amber-900 dark:bg-amber-900 dark:text-amber-100">a confirmar</Badge>}
                  {canEdit && (
                    <span className="ml-auto">
                      <FieldConfirmButton question="Apagar este item?" confirmLabel="Apagar" onConfirm={() => remove(index)}>
                        <Trash2 className="h-4 w-4" /> Remover
                      </FieldConfirmButton>
                    </span>
                  )}
                </div>
                <div className="grid gap-3 sm:grid-cols-3">
                  <FieldRow label="Categoria">
                    <FieldSelect value={item.category} disabled={disabled} onChange={(v) => setItem(index, { category: v })} options={KNOWLEDGE_CATEGORIES} />
                  </FieldRow>
                  <FieldRow label="Vale para">
                    <FieldSelect value={item.line} disabled={disabled} onChange={(v) => setItem(index, { line: v })} options={lineOptions} />
                  </FieldRow>
                  <FieldRow label="A IA pode citar o preço?">
                    <FieldSelect
                      value={item.can_quote_price ? "sim" : "nao"}
                      disabled={disabled}
                      onChange={(v) => setItem(index, { can_quote_price: v === "sim" })}
                      options={[
                        { value: "nao", label: "Não" },
                        { value: "sim", label: "Sim" },
                      ]}
                    />
                  </FieldRow>
                </div>
                <FieldRow label="Título">
                  <Input value={item.title} disabled={disabled} placeholder="Ex.: Botox (com a equipe)" onChange={(e) => setItem(index, { title: e.target.value })} />
                </FieldRow>
                <FieldRow label="O que a IA deve saber">
                  <Textarea rows={3} value={item.content} disabled={disabled} onChange={(e) => setItem(index, { content: e.target.value })} />
                </FieldRow>
                {laisyPrice && (
                  <p className="text-xs text-amber-700 dark:text-amber-300">
                    Atenção: este preço está liberado numa linha que não passa preço de procedimento. Confira se é isso mesmo.
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      </FieldSection>
    </div>
  );
}
