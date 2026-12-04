// Tela "IA de autoatendimento": ler e salvar a configuração (com histórico de versões).
// Só sessão do usuário (RLS): funciona sem a chave de serviço. Salvar: dono ou administrador.
import { NextResponse } from 'next/server'
import { aiCallerUser } from '@/lib/ai-agent/access'
import { readConfig, saveConfig } from '@/lib/ai-agent/config-store'
import { validateConfig } from '@/lib/ai-agent/config'
import type { ConfigResponse, SaveConfigRequest, SaveConfigResponse } from '@/lib/ai-agent/api-types'

export const dynamic = 'force-dynamic'

async function stagesOf(db: NonNullable<Awaited<ReturnType<typeof aiCallerUser>>>['supabase'], accountId: string): Promise<string[]> {
  const { data: pipe } = await db.from('pipelines').select('id').eq('account_id', accountId).eq('is_default', true).maybeSingle()
  if (!pipe) return []
  const { data } = await db.from('pipeline_stages').select('name, position').eq('pipeline_id', pipe.id).order('position')
  return (data ?? []).map((s) => s.name as string)
}

export async function GET() {
  const me = await aiCallerUser()
  if (!me) return NextResponse.json({ error: 'sem acesso' }, { status: 403 })
  const db = me.supabase
  const [stored, stages, { data: tpl }, { data: versions }] = await Promise.all([
    readConfig(db, me.accountId),
    stagesOf(db, me.accountId),
    db.from('message_templates').select('name, status').eq('account_id', me.accountId).order('name'),
    db
      .from('ai_agent_config_versions')
      .select('id, version, note, enabled, created_at, author:profiles(full_name)')
      .eq('account_id', me.accountId)
      .order('version', { ascending: false })
      .limit(100),
  ])
  const body: ConfigResponse = {
    config: stored.config,
    enabled: stored.enabled,
    version: stored.version,
    canEdit: me.canEdit,
    stages,
    templates: (tpl ?? []).map((t) => ({ name: t.name as string, status: String(t.status ?? '') })),
    versions: (versions ?? []).map((v) => {
      const author = v.author as { full_name?: string | null } | { full_name?: string | null }[] | null
      const a = Array.isArray(author) ? author[0] : author
      return {
        id: v.id as string,
        version: v.version as number,
        note: (v.note as string | null) ?? null,
        enabled: !!v.enabled,
        created_at: v.created_at as string,
        created_by_name: a?.full_name ?? null,
      }
    }),
    issues: validateConfig(stored.config, stages),
  }
  return NextResponse.json(body)
}

export async function PUT(request: Request) {
  const me = await aiCallerUser()
  if (!me) return NextResponse.json({ ok: false, error: 'sem acesso' } satisfies SaveConfigResponse, { status: 403 })
  if (!me.canEdit) return NextResponse.json({ ok: false, error: 'Só dono ou administrador altera a IA.' } satisfies SaveConfigResponse, { status: 403 })
  let body: SaveConfigRequest
  try {
    body = (await request.json()) as SaveConfigRequest
  } catch {
    return NextResponse.json({ ok: false, error: 'Pedido inválido.' } satisfies SaveConfigResponse, { status: 400 })
  }
  const r = await saveConfig(me.supabase, { accountId: me.accountId, profileId: me.profileId, config: body.config, enabled: !!body.enabled, note: body.note })
  if (!r.ok) return NextResponse.json(r satisfies SaveConfigResponse, { status: 409 })
  const stages = await stagesOf(me.supabase, me.accountId)
  return NextResponse.json({ ok: true, version: r.version, config: r.config, issues: validateConfig(r.config, stages) } satisfies SaveConfigResponse)
}
