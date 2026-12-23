// Base de recorrência (só na instalação da Velar). O quadro e o formulário do card chamam esta rota depois de mudar
// a etapa: se o card foi para a etapa configurada (padrão "Fechou"), cria um card para o mesmo paciente no funil
// "Base de recorrência" e cancela o follow-up da IA. Roda com a sessão do usuário (RLS), então o card novo fica
// no nome de quem moveu.
import { NextResponse } from 'next/server'
import { getCurrentAccount, toErrorResponse } from '@/lib/auth/account'
import { IS_VELAR } from '@/lib/brand'
import { readConfig } from '@/lib/ai-agent/config-store'
import { decideRecurrence } from '@/lib/pipelines/recurrence'
import { supabaseAdmin } from '@/lib/automations/admin-client'

export const dynamic = 'force-dynamic'

export interface RecurrenceResponse {
  created: boolean
  /** Mensagem para mostrar à equipe (só quando vale avisar). */
  message: string | null
  pipeline?: string
  stage?: string
}

export async function POST(request: Request) {
  if (!IS_VELAR) return NextResponse.json({ created: false, message: null } satisfies RecurrenceResponse)
  let ctx: Awaited<ReturnType<typeof getCurrentAccount>>
  try {
    ctx = await getCurrentAccount()
  } catch (err) {
    return toErrorResponse(err)
  }
  const body = (await request.json().catch(() => null)) as { deal_id?: unknown } | null
  const dealId = typeof body?.deal_id === 'string' ? body.deal_id : ''
  if (!dealId) return NextResponse.json({ error: 'deal_id obrigatório' }, { status: 400 })
  const db = ctx.supabase

  const { data: deal } = await db
    .from('deals')
    .select('id, account_id, pipeline_id, stage_id, contact_id, conversation_id, title, currency, assigned_to')
    .eq('id', dealId)
    .maybeSingle()
  if (!deal || deal.account_id !== ctx.accountId) return NextResponse.json({ error: 'card não encontrado' }, { status: 404 })

  const stored = await readConfig(db, ctx.accountId)
  const cfg = stored.config.recurrence
  const [{ data: stage }, { data: pipe }, { data: target }] = await Promise.all([
    db.from('pipeline_stages').select('name').eq('id', deal.stage_id).maybeSingle(),
    db.from('pipelines').select('name').eq('id', deal.pipeline_id).maybeSingle(),
    db.from('pipelines').select('id, pipeline_stages(id, name, position)').eq('account_id', ctx.accountId).eq('name', cfg.pipeline).limit(1).maybeSingle(),
  ])
  let alreadyThere = false
  if (target && deal.contact_id) {
    const { data: open } = await db.from('deals').select('id').eq('pipeline_id', target.id).eq('contact_id', deal.contact_id).eq('status', 'open').limit(1)
    alreadyThere = !!open?.length
  }
  const decision = decideRecurrence({
    cfg,
    stage: (stage?.name as string) ?? null,
    pipeline: (pipe?.name as string) ?? null,
    target: target ? { id: target.id as string, stages: ((target.pipeline_stages ?? []) as { id: string; name: string; position: number }[]) } : null,
    alreadyThere,
  })
  if (!decision.create) return NextResponse.json({ created: false, message: decision.notify ? decision.reason : null } satisfies RecurrenceResponse)

  const { error } = await db.from('deals').insert({
    account_id: ctx.accountId,
    user_id: ctx.userId,
    pipeline_id: target!.id,
    stage_id: decision.stageId,
    contact_id: deal.contact_id,
    conversation_id: deal.conversation_id,
    title: deal.title,
    value: 0,
    currency: deal.currency ?? 'BRL',
    assigned_to: deal.assigned_to,
    status: 'open',
  })
  if (error) return NextResponse.json({ created: false, message: `Não foi possível criar o card em "${cfg.pipeline}": ${error.message}` } satisfies RecurrenceResponse)

  // Daqui em diante é a equipe: nenhum follow-up da IA fica pendente para este paciente.
  if (deal.conversation_id) {
    try {
      await supabaseAdmin()
        .from('followup_jobs')
        .update({ state: 'canceled', reason: 'paciente fechou: foi para a Base de recorrência', updated_at: new Date().toISOString() })
        .eq('conversation_id', deal.conversation_id)
        .in('state', ['pending', 'waiting_template'])
    } catch {
      // sem a chave de serviço: o motor também não manda nada para quem está num funil da equipe
    }
  }
  return NextResponse.json({ created: true, message: null, pipeline: cfg.pipeline, stage: decision.stageName } satisfies RecurrenceResponse)
}
