"use client";

// Tela "IA de autoatendimento": a equipe programa a IA do WhatsApp sem código. A página carrega a configuração
// salva, guarda a versão em edição e passa para cada aba; "Salvar versão" grava tudo de uma vez e gera uma versão
// no histórico. A antiga demonstração da fase 0 virou a última aba (components/ai-autoatendimento/demo-tab).

import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { AlertTriangle, RotateCcw, Save } from "lucide-react";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { validateConfig, type AgentConfig } from "@/lib/ai-agent/config";
import type { ConfigResponse, SaveConfigRequest, SaveConfigResponse } from "@/lib/ai-agent/api-types";
import type { TabProps } from "@/components/ai-autoatendimento/types";
import { StatusTab } from "@/components/ai-autoatendimento/status-tab";
import { PersonaTab } from "@/components/ai-autoatendimento/persona-tab";
import { KnowledgeTab } from "@/components/ai-autoatendimento/knowledge-tab";
import { QualificationTab } from "@/components/ai-autoatendimento/qualification-tab";
import { StageRulesTab } from "@/components/ai-autoatendimento/stage-rules-tab";
import { FollowupTab } from "@/components/ai-autoatendimento/followup-tab";
import { LimitsTab } from "@/components/ai-autoatendimento/limits-tab";
import { SimulatorTab } from "@/components/ai-autoatendimento/simulator-tab";
import { LogTab } from "@/components/ai-autoatendimento/log-tab";
import { VersionsTab } from "@/components/ai-autoatendimento/versions-tab";
import { DemoTab } from "@/components/ai-autoatendimento/demo-tab";
import { FieldConfirmButton } from "@/components/ai-autoatendimento/field-ui";

const TABS = [
  { id: "status", label: "Status e modo" },
  { id: "persona", label: "Persona" },
  { id: "conhecimento", label: "Base de conhecimento" },
  { id: "qualificacao", label: "Qualificação" },
  { id: "etapas", label: "Mudança de etapa" },
  { id: "follow-up", label: "Follow-up" },
  { id: "limites", label: "Regras e limites" },
  { id: "simulador", label: "Simulador" },
  { id: "registro", label: "Registro" },
  { id: "versoes", label: "Versões" },
  { id: "demonstracao", label: "Demonstração" },
] as const;
type TabId = (typeof TABS)[number]["id"];

function toTabId(v: unknown): TabId {
  return TABS.find((t) => t.id === v)?.id ?? "status";
}

function tabFromHash(): TabId {
  if (typeof window === "undefined") return "status";
  return toTabId(decodeURIComponent(window.location.hash.replace(/^#/, "")));
}

type LoadState = { kind: "loading" } | { kind: "denied" } | { kind: "error"; message: string } | { kind: "ready" };

export default function IaAutoatendimentoPage() {
  useDocumentTitle("IA de autoatendimento");
  const [state, setState] = useState<LoadState>({ kind: "loading" });
  const [data, setData] = useState<ConfigResponse | null>(null);
  const [draft, setDraft] = useState<AgentConfig | null>(null);
  const [draftEnabled, setDraftEnabled] = useState(false);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [tab, setTab] = useState<TabId>("status");

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/ai-agent/config", { cache: "no-store" });
      if (res.status === 403) return setState({ kind: "denied" });
      if (!res.ok) {
        const j = (await res.json().catch(() => null)) as { error?: string } | null;
        return setState({ kind: "error", message: j?.error ?? "O servidor não respondeu como esperado." });
      }
      const json = (await res.json()) as ConfigResponse;
      setData(json);
      setDraft(json.config);
      setDraftEnabled(json.enabled);
      setState({ kind: "ready" });
    } catch {
      setState({ kind: "error", message: "Sem conexão com o servidor." });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Aba ativa no endereço (#qualificacao), para dar para mandar o link.
  useEffect(() => {
    const sync = () => setTab(tabFromHash());
    sync();
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);

  function changeTab(v: unknown) {
    const id = toTabId(v);
    setTab(id);
    window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}#${id}`);
  }

  const dirty = useMemo(() => {
    if (!data || !draft) return false;
    return draftEnabled !== data.enabled || JSON.stringify(draft) !== JSON.stringify(data.config);
  }, [data, draft, draftEnabled]);

  const issues = useMemo(() => (draft && data ? validateConfig(draft, data.stages) : []), [draft, data]);

  // Aviso do navegador ao sair com alteração não salva.
  useEffect(() => {
    if (!dirty) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty]);

  async function save() {
    if (!draft) return;
    setSaving(true);
    try {
      const body: SaveConfigRequest = { config: draft, enabled: draftEnabled, ...(note.trim() ? { note: note.trim() } : {}) };
      const res = await fetch("/api/ai-agent/config", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const json = (await res.json().catch(() => null)) as SaveConfigResponse | null;
      if (res.status === 403) throw new Error("Só dono ou administrador altera a IA.");
      if (!res.ok || !json || !json.ok) throw new Error((json && !json.ok && json.error) || "Não foi possível salvar. Tente de novo.");
      toast.success(`Versão ${json.version} salva.`);
      setNote("");
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível salvar.");
    } finally {
      setSaving(false);
    }
  }

  function discard() {
    if (!data) return;
    setDraft(data.config);
    setDraftEnabled(data.enabled);
    setNote("");
  }

  if (state.kind === "denied") {
    return <div className="p-6 text-sm text-muted-foreground">Esta tela não está liberada para a sua conta.</div>;
  }
  if (state.kind === "error" && !data) {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center gap-3 p-6 text-center">
        <p className="text-sm text-muted-foreground">Não foi possível carregar a configuração da IA. {state.message}</p>
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            setState({ kind: "loading" });
            void load();
          }}
        >
          <RotateCcw className="h-4 w-4" /> Tentar de novo
        </Button>
      </div>
    );
  }
  if (!data || !draft) return <div className="p-6 text-sm text-muted-foreground">Carregando…</div>;

  const tabProps: TabProps = { config: draft, onChange: setDraft, canEdit: data.canEdit, stages: data.stages, templates: data.templates };

  return (
    <div className="flex min-w-0 flex-col gap-4 lg:p-2">
      <header className="space-y-1">
        <h1 className="text-xl font-semibold">IA de autoatendimento</h1>
        <p className="text-sm text-muted-foreground">
          Programe aqui como a IA atende no WhatsApp: modo, jeito de falar, o que ela sabe, como qualifica, quando muda a etapa e quando faz follow-up.
          {data.version > 0 ? ` Versão atual: ${data.version}.` : " Ainda sem versão salva (configuração padrão)."}
        </p>
      </header>

      {state.kind === "error" && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-destructive/40 px-3 py-2 text-xs text-destructive">
          Não foi possível atualizar a configuração. {state.message}
          <Button size="sm" variant="ghost" className="h-7" onClick={() => void load()}>
            Tentar de novo
          </Button>
        </div>
      )}

      <Tabs value={tab} onValueChange={changeTab} className="min-w-0">
        <div className="-mx-1 overflow-x-auto px-1 pb-1">
          <TabsList className="w-max">
            {TABS.map((t) => (
              <TabsTrigger key={t.id} value={t.id} className="px-2.5">
                {t.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>

        <TabsContent value="status" className="pt-2">
          {tab === "status" && <StatusTab {...tabProps} enabled={draftEnabled} onEnabledChange={setDraftEnabled} />}
        </TabsContent>
        <TabsContent value="persona" className="pt-2">
          {tab === "persona" && <PersonaTab {...tabProps} />}
        </TabsContent>
        <TabsContent value="conhecimento" className="pt-2">
          {tab === "conhecimento" && <KnowledgeTab {...tabProps} />}
        </TabsContent>
        <TabsContent value="qualificacao" className="pt-2">
          {tab === "qualificacao" && <QualificationTab {...tabProps} />}
        </TabsContent>
        <TabsContent value="etapas" className="pt-2">
          {tab === "etapas" && <StageRulesTab {...tabProps} />}
        </TabsContent>
        <TabsContent value="follow-up" className="pt-2">
          {tab === "follow-up" && <FollowupTab {...tabProps} />}
        </TabsContent>
        <TabsContent value="limites" className="pt-2">
          {tab === "limites" && <LimitsTab {...tabProps} />}
        </TabsContent>
        <TabsContent value="simulador" className="pt-2">
          {tab === "simulador" && <SimulatorTab {...tabProps} />}
        </TabsContent>
        <TabsContent value="registro" className="pt-2">
          {tab === "registro" && <LogTab />}
        </TabsContent>
        <TabsContent value="versoes" className="pt-2">
          {tab === "versoes" && <VersionsTab versions={data.versions} version={data.version} canEdit={data.canEdit} dirty={dirty} onRestored={load} />}
        </TabsContent>
        <TabsContent value="demonstracao" className="pt-2">
          {tab === "demonstracao" && <DemoTab />}
        </TabsContent>
      </Tabs>

      {dirty && data.canEdit && (
        <div className="sticky bottom-0 z-20 -mx-1 space-y-2 rounded-t-xl border bg-background/95 p-3 shadow-lg backdrop-blur">
          {issues.length > 0 && (
            <div className="space-y-1 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100">
              <p className="flex items-center gap-1.5 font-medium">
                <AlertTriangle className="h-3.5 w-3.5" /> Confira antes de salvar (dá para salvar assim mesmo):
              </p>
              <ul className="list-disc space-y-0.5 pl-5">
                {issues.map((m, i) => (
                  <li key={i}>{m}</li>
                ))}
              </ul>
            </div>
          )}
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <span className="text-sm font-medium whitespace-nowrap">Alterações não salvas</span>
            <Input aria-label="O que mudou?" placeholder="O que mudou? (opcional)" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} className="sm:flex-1" />
            <div className="flex flex-wrap items-center gap-2">
              <Button onClick={() => void save()} disabled={saving}>
                <Save className="h-4 w-4" /> {saving ? "Salvando…" : "Salvar versão"}
              </Button>
              <FieldConfirmButton variant="ghost" size="default" question="Descartar tudo o que mudou?" confirmLabel="Descartar" disabled={saving} onConfirm={discard}>
                Descartar alterações
              </FieldConfirmButton>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
