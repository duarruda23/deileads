// Estrutura da reunião de 22/12 (etapa nova, Base de recorrência, etiquetas de interesse). GET diz o que falta;
// POST cria o que falta, com a sessão de quem clicou (dono ou administrador). Nada é apagado nem renomeado.
import { NextResponse } from 'next/server'
import { aiCallerUser } from '@/lib/ai-agent/access'
import { RECURRENCE_PIPELINE, STAGE_NOT_NOW } from '@/lib/ai-agent/config'
import { INTEREST_TAG_COLOR, NOT_NOW_COLOR, RECURRENCE_STAGES, planStructure, type StructureState } from '@/lib/ai-agent/structure'

export const dynamic = 'force-dynamic'

export interface StructureResponse {
  funnel: string | null
  missing: { notNowStage: boolean; recurrencePipeline: boolean; tags: string[] }
  done: boolean
  created?: string[]
  error?: string
}

type Caller = NonNullable<Awaited<ReturnType<typeof aiCallerUser>>>

async function readState(me: Caller): Promise<StructureState> {
  const db = me.supabase
  const { data: funnel } = await db.from('pipelines').select('id, name, pipeline_stages(id, name, position, stage_type)').eq('account_id', me.accountId).eq('is_default', true).maybeSingle()
  const { data: pipes } = await db.from('pipelines').select('name').eq('account_id', me.accountId)
  const { data: tags } = await db.from('tags').select('name').eq('account_id', me.accountId)
  return {
    funnel: funnel ? { id: funnel.id as string, name: funnel.name as string, stages: (funnel.pipeline_stages ?? []) as NonNullable<StructureState['funnel']>['stages'] } : null,
    pipelines: (pipes ?? []).map((p) => p.name as string),
    tags: (tags ?? []).map((t) => t.name as string),
  }
}

function toResponse(state: StructureState, extra: Partial<StructureResponse> = {}): StructureResponse {
  const plan = planStructure(state)
  return {
    funnel: state.funnel?.name ?? null,
    missing: { notNowStage: !!plan.notNow, recurrencePipeline: plan.createRecurrencePipeline, tags: plan.missingTags },
    done: plan.done,
    ...extra,
  }
}

export async function GET() {
  const me = await aiCallerUser()
  if (!me) return NextResponse.json({ error: 'sem acesso' }, { status: 403 })
  return NextResponse.json(toResponse(await readState(me)))
}

export async function POST() {
  const me = await aiCallerUser()
  if (!me) return NextResponse.json({ error: 'sem acesso' }, { status: 403 })
  if (!me.canEdit) return NextResponse.json({ error: 'Só o dono ou um administrador da conta pode criar.' }, { status: 403 })
  const db = me.supabase
  const state = await readState(me)
  const plan = planStructure(state)
  const created: string[] = []
  const fail = async (msg: string) => NextResponse.json(toResponse(await readState(me), { created, error: msg }), { status: 500 })

  if (plan.notNow && state.funnel) {
    // Abre espaço de trás para frente, para nenhuma posição repetir no meio do caminho.
    for (const s of [...plan.notNow.shift].sort((a, b) => b.position - a.position)) {
      const { error } = await db.from('pipeline_stages').update({ position: s.position }).eq('id', s.id)
      if (error) return fail(`Não foi possível reordenar as etapas: ${error.message}`)
    }
    const { error } = await db
      .from('pipeline_stages')
      .insert({ pipeline_id: state.funnel.id, name: STAGE_NOT_NOW, position: plan.notNow.position, color: NOT_NOW_COLOR, stage_type: 'open' })
    if (error) return fail(`Não foi possível criar a etapa "${STAGE_NOT_NOW}": ${error.message}`)
    created.push(`etapa "${STAGE_NOT_NOW}" no funil ${state.funnel.name}`)
  }

  if (plan.createRecurrencePipeline) {
    const { data: pipe, error } = await db.from('pipelines').insert({ user_id: me.authUserId, account_id: me.accountId, name: RECURRENCE_PIPELINE }).select('id').single()
    if (error || !pipe) return fail(`Não foi possível criar o funil "${RECURRENCE_PIPELINE}": ${error?.message ?? '?'}`)
    const { error: e2 } = await db.from('pipeline_stages').insert(RECURRENCE_STAGES.map((s, i) => ({ pipeline_id: pipe.id, name: s.name, color: s.color, stage_type: s.stage_type, position: i })))
    if (e2) return fail(`O funil foi criado, mas as etapas não: ${e2.message}`)
    created.push(`funil "${RECURRENCE_PIPELINE}" (${RECURRENCE_STAGES.map((s) => s.name).join(', ')})`)
  }

  if (plan.missingTags.length) {
    const { error } = await db.from('tags').insert(plan.missingTags.map((name) => ({ user_id: me.authUserId, account_id: me.accountId, name, color: INTEREST_TAG_COLOR })))
    if (error) return fail(`Não foi possível criar as etiquetas: ${error.message}`)
    created.push(`${plan.missingTags.length} etiqueta(s) de interesse: ${plan.missingTags.join(', ')}`)
  }
  return NextResponse.json(toResponse(await readState(me), { created }))
}
