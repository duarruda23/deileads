// Quem chama as rotas da IA: usuário logado, membro da conta, com o recurso 'ai_agent' em beta_features. SERVER-ONLY.
import { createClient } from '@/lib/supabase/server'
import { supabaseAdmin } from '@/lib/automations/admin-client'

export const AI_AGENT_FEATURE = 'ai_agent'

export interface AiCaller {
  authUserId: string
  profileId: string
  accountId: string
  role: string | null
}

export async function aiCaller(): Promise<AiCaller | null> {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return null
  const { data: profile } = await supabaseAdmin()
    .from('profiles')
    .select('id, account_id, account_role, beta_features')
    .eq('user_id', user.id)
    .maybeSingle()
  if (!profile?.account_id) return null
  if (!((profile.beta_features ?? []) as string[]).includes(AI_AGENT_FEATURE)) return null
  return { authUserId: user.id, profileId: profile.id, accountId: profile.account_id, role: profile.account_role ?? null }
}

/**
 * Igual a aiCaller, mas só com a sessão do usuário (RLS), sem a chave de serviço. Usado pelas rotas da tela
 * "IA de autoatendimento" (configuração, versões, registro, desfazer), que assim funcionam mesmo antes de
 * SUPABASE_SERVICE_ROLE_KEY existir no ambiente. Devolve também o cliente para as consultas seguintes.
 */
export async function aiCallerUser() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return null
  const { data: profile } = await supabase
    .from('profiles')
    .select('id, account_id, account_role, beta_features')
    .eq('user_id', user.id)
    .maybeSingle()
  if (!profile?.account_id) return null
  if (!((profile.beta_features ?? []) as string[]).includes(AI_AGENT_FEATURE)) return null
  const role = (profile.account_role as string | null) ?? null
  return {
    supabase,
    authUserId: user.id,
    profileId: profile.id as string,
    accountId: profile.account_id as string,
    role,
    canEdit: role === 'owner' || role === 'admin',
  }
}
