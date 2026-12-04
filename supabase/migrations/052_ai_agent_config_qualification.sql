-- ============================================================
-- 052: IA de autoatendimento configurável pela equipe, qualificação do lead,
-- mudança automática de etapa (com desfazer) e registro das decisões da IA.
--
-- Só aditiva. Desligada por padrão como a 051: só age em conta com
-- ai_agent_settings.enabled = true.
-- ============================================================

-- Configuração editável na tela (ver src/lib/ai-agent/config.ts: normalizeConfig).
ALTER TABLE ai_agent_settings ADD COLUMN IF NOT EXISTS config JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE ai_agent_settings ADD COLUMN IF NOT EXISTS config_version INTEGER NOT NULL DEFAULT 0;
ALTER TABLE ai_agent_settings ADD COLUMN IF NOT EXISTS updated_by UUID REFERENCES profiles(id) ON DELETE SET NULL;

-- Administradores da conta editam a configuração pela tela (sem precisar da chave de serviço).
DROP POLICY IF EXISTS "Admins insert own account ai settings" ON ai_agent_settings;
CREATE POLICY "Admins insert own account ai settings" ON ai_agent_settings FOR INSERT
  WITH CHECK (is_account_member(account_id, 'admin'));
DROP POLICY IF EXISTS "Admins update own account ai settings" ON ai_agent_settings;
CREATE POLICY "Admins update own account ai settings" ON ai_agent_settings FOR UPDATE
  USING (is_account_member(account_id, 'admin'))
  WITH CHECK (is_account_member(account_id, 'admin'));

-- Histórico de versões: cada gravação vira uma linha. "Voltar versão" grava uma versão nova com o conteúdo antigo.
CREATE TABLE IF NOT EXISTS ai_agent_config_versions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  config JSONB NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT false,
  note TEXT,
  created_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (account_id, version)
);
CREATE INDEX IF NOT EXISTS idx_ai_config_versions_account ON ai_agent_config_versions(account_id, version DESC);
ALTER TABLE ai_agent_config_versions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Members read own account ai config versions" ON ai_agent_config_versions;
CREATE POLICY "Members read own account ai config versions" ON ai_agent_config_versions FOR SELECT
  USING (is_account_member(account_id));
DROP POLICY IF EXISTS "Admins insert own account ai config versions" ON ai_agent_config_versions;
CREATE POLICY "Admins insert own account ai config versions" ON ai_agent_config_versions FOR INSERT
  WITH CHECK (is_account_member(account_id, 'admin'));

-- Qualificação feita pela IA, no contato (aparece no card do funil e filtra a lista).
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS ai_answers JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS ai_score INTEGER;
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS ai_class TEXT
  CHECK (ai_class IS NULL OR ai_class IN ('quente', 'morno', 'frio', 'desqualificado'));
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS ai_qualified_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_contacts_ai_class ON contacts(account_id, ai_class) WHERE ai_class IS NOT NULL;

-- Movimentos de etapa feitos pela IA. Desfazer volta o lead para a etapa anterior (feito por uma pessoa,
-- então fica no deal_stage_history com o usuário e a IA não mexe mais nesse lead).
CREATE TABLE IF NOT EXISTS ai_stage_moves (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  deal_id UUID NOT NULL REFERENCES deals(id) ON DELETE CASCADE,
  conversation_id UUID REFERENCES conversations(id) ON DELETE SET NULL,
  from_stage_id UUID REFERENCES pipeline_stages(id) ON DELETE SET NULL,
  to_stage_id UUID NOT NULL REFERENCES pipeline_stages(id) ON DELETE CASCADE,
  event TEXT NOT NULL,
  rule_id TEXT,
  reason TEXT,
  undone_at TIMESTAMPTZ,
  undone_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_ai_stage_moves_deal ON ai_stage_moves(deal_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_stage_moves_account ON ai_stage_moves(account_id, created_at DESC);
ALTER TABLE ai_stage_moves ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Members read own account ai stage moves" ON ai_stage_moves;
CREATE POLICY "Members read own account ai stage moves" ON ai_stage_moves FOR SELECT
  USING (is_account_member(account_id));
DROP POLICY IF EXISTS "Agents mark ai stage moves undone" ON ai_stage_moves;
CREATE POLICY "Agents mark ai stage moves undone" ON ai_stage_moves FOR UPDATE
  USING (is_account_member(account_id, 'agent'))
  WITH CHECK (is_account_member(account_id, 'agent'));

-- Registro de cada decisão da IA por lead (aba "Registro").
-- kind: reply | draft | qualify | stage | followup_scheduled | followup_sent | followup_skipped | handoff | opt_out | out_of_hours | error
CREATE TABLE IF NOT EXISTS ai_decision_log (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  conversation_id UUID REFERENCES conversations(id) ON DELETE CASCADE,
  contact_id UUID REFERENCES contacts(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  summary TEXT NOT NULL,
  detail JSONB NOT NULL DEFAULT '{}'::jsonb,
  config_version INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_ai_decision_log_account ON ai_decision_log(account_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_decision_log_contact ON ai_decision_log(contact_id, created_at DESC);
ALTER TABLE ai_decision_log ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Members read own account ai decision log" ON ai_decision_log;
CREATE POLICY "Members read own account ai decision log" ON ai_decision_log FOR SELECT
  USING (is_account_member(account_id));

-- Follow-up: guarda de qual cadência e passo veio (o texto/modelo é lido da configuração na hora de enviar).
ALTER TABLE followup_jobs ADD COLUMN IF NOT EXISTS cadence_name TEXT;
ALTER TABLE followup_jobs ADD COLUMN IF NOT EXISTS lead_class TEXT;
CREATE INDEX IF NOT EXISTS idx_followup_contact_sent ON followup_jobs(contact_id) WHERE state = 'sent';
