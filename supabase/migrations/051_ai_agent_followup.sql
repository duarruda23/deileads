-- ============================================================
-- 051: Atendimento por IA (rascunho/automático) e fila de follow-up.
--
-- Primeira conta a usar: Clínica Velar (instalação própria). O código é
-- genérico e fica DESLIGADO por padrão: só roda para a conta que tiver uma
-- linha em ai_agent_settings com enabled = true E o perfil com
-- 'ai_agent' em profiles.beta_features (011). Sem ANTHROPIC_API_KEY no
-- ambiente, nenhum rascunho é gerado.
--
-- Só aditiva: tabelas novas e colunas novas com default. Nada existente muda
-- de comportamento.
-- ============================================================

-- Configuração por conta: persona, linhas, textos de follow-up e escala de
-- tempo (para demonstrar a cadência com prazos encurtados).
CREATE TABLE IF NOT EXISTS ai_agent_settings (
  account_id UUID PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  enabled BOOLEAN NOT NULL DEFAULT false,
  -- 'draft': a IA escreve e a recepção aprova. 'auto': envia direto.
  mode TEXT NOT NULL DEFAULT 'draft' CHECK (mode IN ('draft', 'auto')),
  model TEXT NOT NULL DEFAULT 'claude-sonnet-5-5',
  -- Prompt base (persona) e regras por linha. Ver src/lib/ai-agent/prompt.ts.
  persona_prompt TEXT NOT NULL DEFAULT '',
  -- { "<linha>": { "label": "...", "entry_keywords": [...], "rules": "...",
  --   "followup_texts": ["passo 1", "passo 2"], "followup_templates": ["t3","t4","t5"] } }
  lines JSONB NOT NULL DEFAULT '{}'::jsonb,
  default_line TEXT,
  -- 1 = tempo real. 0.002 = 2 h viram ~14 s (demonstração). Escala também
  -- a janela de 24 h e desliga o horário comercial quando < 1.
  followup_time_scale NUMERIC NOT NULL DEFAULT 1 CHECK (followup_time_scale > 0 AND followup_time_scale <= 1),
  -- { "tz": "America/Recife", "days": { "1": [8,19], ..., "6": [8,13] } }
  business_hours JSONB NOT NULL DEFAULT '{}'::jsonb,
  -- Etapas do funil que a IA move, pelo nome: { "on_ai_reply": "Em atendimento (IA)",
  --   "on_handoff": "Qualificado", "on_handoff_quer_agendar": "Agendamento proposto" }
  stage_automation JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE ai_agent_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Members read own account ai settings" ON ai_agent_settings;
CREATE POLICY "Members read own account ai settings" ON ai_agent_settings FOR SELECT
  USING (is_account_member(account_id));

-- Estado da conversa para a IA.
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS ai_line TEXT;
-- 'ai': a IA atende. 'human': alguém assumiu (por passagem ou respondendo).
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS ai_state TEXT NOT NULL DEFAULT 'ai';
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS ai_handoff_reason TEXT;
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS ai_handoff_note TEXT;
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS ai_handoff_at TIMESTAMPTZ;
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS ai_disclosed_at TIMESTAMPTZ;

-- "Parar"/"sair": bloqueia IA e follow-up para o contato.
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS opted_out_at TIMESTAMPTZ;

-- Rascunhos da IA (modo rascunho) e histórico do que ela propôs.
CREATE TABLE IF NOT EXISTS ai_drafts (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  -- Última mensagem do cliente que a IA leu. Se chegar outra antes de enviar,
  -- o rascunho fica velho ('stale') e não sai.
  based_on_message_id UUID REFERENCES messages(id) ON DELETE SET NULL,
  content TEXT,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'sent', 'discarded', 'stale', 'handoff', 'error')),
  handoff_reason TEXT,
  handoff_note TEXT,
  error TEXT,
  decided_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  decided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_ai_drafts_conversation ON ai_drafts(conversation_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_drafts_pending ON ai_drafts(account_id) WHERE status = 'pending';

ALTER TABLE ai_drafts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Members read own account drafts" ON ai_drafts;
CREATE POLICY "Members read own account drafts" ON ai_drafts FOR SELECT
  USING (is_account_member(account_id));

-- Fila de follow-up. Varrida a cada minuto (/api/followup/cron).
CREATE TABLE IF NOT EXISTS followup_jobs (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  contact_id UUID NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  cadence TEXT NOT NULL DEFAULT 'sem_resposta',
  step INTEGER NOT NULL,
  due_at TIMESTAMPTZ NOT NULL,
  -- pending -> sending -> sent | skipped | waiting_template | canceled | failed
  state TEXT NOT NULL DEFAULT 'pending'
    CHECK (state IN ('pending', 'sending', 'sent', 'skipped', 'waiting_template', 'canceled', 'failed')),
  -- Como saiu ou por que não saiu (texto livre, modelo, motivo do pulo).
  send_kind TEXT,
  reason TEXT,
  -- Etapa do funil quando o job foi criado: mudou, o follow-up não sai.
  deal_stage_id UUID,
  sent_message_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (conversation_id, cadence, step, created_at)
);
CREATE INDEX IF NOT EXISTS idx_followup_due ON followup_jobs(due_at) WHERE state IN ('pending', 'waiting_template');
CREATE INDEX IF NOT EXISTS idx_followup_conversation ON followup_jobs(conversation_id, created_at DESC);

ALTER TABLE followup_jobs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Members read own account followups" ON followup_jobs;
CREATE POLICY "Members read own account followups" ON followup_jobs FOR SELECT
  USING (is_account_member(account_id));
