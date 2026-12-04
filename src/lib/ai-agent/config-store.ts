// Leitura e gravação da configuração da IA com o cliente Supabase que a rota passar (sessão do usuário, via RLS,
// ou a chave de serviço no motor). SERVER-ONLY.
import type { SupabaseClient } from '@supabase/supabase-js'
import { DEFAULT_CONFIG, normalizeConfig, type AgentConfig } from './config'

export interface StoredConfig {
  config: AgentConfig
  enabled: boolean
  version: number
  /** Escala de tempo da demonstração (1 = real). */
  scale: number
  model: string
  exists: boolean
}

export async function readConfig(db: SupabaseClient, accountId: string): Promise<StoredConfig> {
  const { data } = await db
    .from('ai_agent_settings')
    .select('enabled, config, config_version, followup_time_scale, model')
    .eq('account_id', accountId)
    .maybeSingle()
  const raw = data?.config && typeof data.config === 'object' && Object.keys(data.config).length ? data.config : DEFAULT_CONFIG
  return {
    config: normalizeConfig(raw),
    enabled: !!data?.enabled,
    version: Number(data?.config_version ?? 0),
    scale: Number(data?.followup_time_scale ?? 1) || 1,
    model: (data?.model as string) || 'claude-sonnet-5-5',
    exists: !!data,
  }
}

/** Grava a configuração e uma versão nova. Devolve o número da versão. */
export async function saveConfig(
  db: SupabaseClient,
  p: { accountId: string; profileId: string; config: unknown; enabled: boolean; note?: string | null },
): Promise<{ ok: true; version: number; config: AgentConfig } | { ok: false; error: string }> {
  const config = normalizeConfig(p.config)
  const current = await readConfig(db, p.accountId)
  const version = current.version + 1
  const now = new Date().toISOString()
  const row = { config, enabled: p.enabled, config_version: version, updated_by: p.profileId, updated_at: now }
  const res = current.exists
    ? await db.from('ai_agent_settings').update(row).eq('account_id', p.accountId).eq('config_version', current.version).select('account_id')
    : await db.from('ai_agent_settings').insert({ account_id: p.accountId, ...row }).select('account_id')
  if (res.error) return { ok: false, error: `Não foi possível salvar: ${res.error.message}` }
  if (!res.data?.length) return { ok: false, error: 'Outra pessoa salvou uma versão agora há pouco. Recarregue a tela e tente de novo.' }
  const { error } = await db.from('ai_agent_config_versions').insert({
    account_id: p.accountId,
    version,
    config,
    enabled: p.enabled,
    note: p.note?.trim().slice(0, 300) || null,
    created_by: p.profileId,
  })
  if (error) return { ok: false, error: `A configuração foi salva, mas o histórico falhou: ${error.message}` }
  return { ok: true, version, config }
}
