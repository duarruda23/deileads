// Desfazer uma mudança de etapa feita pela IA: volta o lead para a etapa anterior, como ação da pessoa logada
// (o histórico do lead registra quem desfez e, por isso, a IA não mexe mais nesse lead).
import { NextResponse } from 'next/server'
import { aiCallerUser } from '@/lib/ai-agent/access'
import type { UndoMoveRequest, UndoMoveResponse } from '@/lib/ai-agent/api-types'

export const dynamic = 'force-dynamic'

const fail = (error: string, status: number) => NextResponse.json({ ok: false, error } satisfies UndoMoveResponse, { status })

export async function POST(request: Request) {
  const me = await aiCallerUser()
  if (!me) return fail('sem acesso', 403)
  if (me.role === 'viewer') return fail('Quem só visualiza não pode desfazer mudanças.', 403)
  const body = (await request.json().catch(() => ({}))) as Partial<UndoMoveRequest>
  if (!body.id) return fail('Escolha a mudança a desfazer.', 400)
  const db = me.supabase
  const { data: mv } = await db
    .from('ai_stage_moves')
    .select('id, deal_id, from_stage_id, to_stage_id, undone_at')
    .eq('account_id', me.accountId)
    .eq('id', body.id)
    .maybeSingle()
  if (!mv) return fail('Mudança não encontrada.', 404)
  if (mv.undone_at) return fail('Essa mudança já foi desfeita.', 409)
  if (!mv.from_stage_id) return fail('Não há etapa anterior para voltar.', 409)
  const { data: deal } = await db.from('deals').select('id, stage_id').eq('id', mv.deal_id).maybeSingle()
  if (!deal) return fail('O lead não existe mais.', 404)
  if (deal.stage_id !== mv.to_stage_id) return fail('O lead já mudou de etapa depois disso; mova pelo funil.', 409)
  const { data: moved, error } = await db
    .from('deals')
    .update({ stage_id: mv.from_stage_id, updated_at: new Date().toISOString() })
    .eq('id', deal.id)
    .eq('stage_id', mv.to_stage_id)
    .select('id')
  if (error) return fail(`Não foi possível desfazer: ${error.message}`, 500)
  if (!moved?.length) return fail('O lead mudou de etapa agora há pouco; recarregue.', 409)
  await db.from('ai_stage_moves').update({ undone_at: new Date().toISOString(), undone_by: me.profileId }).eq('id', mv.id)
  return NextResponse.json({ ok: true } satisfies UndoMoveResponse)
}
