// Voltar versão: grava uma versão nova com o conteúdo da versão escolhida (o histórico nunca é apagado).
import { NextResponse } from 'next/server'
import { aiCallerUser } from '@/lib/ai-agent/access'
import { saveConfig } from '@/lib/ai-agent/config-store'
import type { RestoreRequest, RestoreResponse } from '@/lib/ai-agent/api-types'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  const me = await aiCallerUser()
  if (!me) return NextResponse.json({ ok: false, error: 'sem acesso' } satisfies RestoreResponse, { status: 403 })
  if (!me.canEdit) return NextResponse.json({ ok: false, error: 'Só dono ou administrador altera a IA.' } satisfies RestoreResponse, { status: 403 })
  const body = (await request.json().catch(() => ({}))) as Partial<RestoreRequest>
  if (!body.versionId) return NextResponse.json({ ok: false, error: 'Escolha uma versão.' } satisfies RestoreResponse, { status: 400 })
  const { data: v } = await me.supabase
    .from('ai_agent_config_versions')
    .select('version, config, enabled')
    .eq('account_id', me.accountId)
    .eq('id', body.versionId)
    .maybeSingle()
  if (!v) return NextResponse.json({ ok: false, error: 'Versão não encontrada.' } satisfies RestoreResponse, { status: 404 })
  const r = await saveConfig(me.supabase, {
    accountId: me.accountId,
    profileId: me.profileId,
    config: v.config,
    enabled: !!v.enabled,
    note: `Voltou para a versão ${v.version}`,
  })
  if (!r.ok) return NextResponse.json(r satisfies RestoreResponse, { status: 409 })
  return NextResponse.json({ ok: true, version: r.version } satisfies RestoreResponse)
}
