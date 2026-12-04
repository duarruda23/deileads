// Aba "Registro": decisões da IA, mudanças de etapa (com desfazer) e fila de follow-up. Só sessão do usuário (RLS).
import { NextResponse } from 'next/server'
import { aiCallerUser } from '@/lib/ai-agent/access'
import type { LogResponse } from '@/lib/ai-agent/api-types'
import type { LeadClass } from '@/lib/ai-agent/config'

export const dynamic = 'force-dynamic'

type Named = { name?: string | null } | { name?: string | null }[] | null
const nameOf = (v: unknown) => {
  const x = v as Named
  return (Array.isArray(x) ? x[0]?.name : x?.name) ?? null
}

export async function GET(request: Request) {
  const me = await aiCallerUser()
  if (!me) return NextResponse.json({ error: 'sem acesso' }, { status: 403 })
  const url = new URL(request.url)
  const contact = url.searchParams.get('contact')
  const limit = Math.min(Math.max(Number(url.searchParams.get('limit')) || 100, 1), 300)
  const db = me.supabase

  let dq = db
    .from('ai_decision_log')
    .select('id, kind, summary, detail, created_at, contact_id, contact:contacts(name)')
    .eq('account_id', me.accountId)
    .order('created_at', { ascending: false })
    .limit(limit)
  if (contact) dq = dq.eq('contact_id', contact)

  const [{ data: decisions }, { data: moves }, { data: queue }] = await Promise.all([
    dq,
    db
      .from('ai_stage_moves')
      .select('id, deal_id, to_stage_id, event, reason, created_at, undone_at, from_stage:pipeline_stages!ai_stage_moves_from_stage_id_fkey(name), to_stage:pipeline_stages!ai_stage_moves_to_stage_id_fkey(name), deal:deals(stage_id, contact:contacts(name))')
      .eq('account_id', me.accountId)
      .order('created_at', { ascending: false })
      .limit(limit),
    db
      .from('followup_jobs')
      .select('id, step, due_at, state, send_kind, reason, updated_at, cadence_name, lead_class, contact:contacts(name)')
      .eq('account_id', me.accountId)
      .order('due_at', { ascending: false })
      .limit(limit),
  ])

  const body: LogResponse = {
    decisions: (decisions ?? []).map((d) => ({
      id: d.id as string,
      kind: d.kind as string,
      summary: d.summary as string,
      detail: (d.detail as Record<string, unknown>) ?? {},
      created_at: d.created_at as string,
      contact_id: (d.contact_id as string | null) ?? null,
      contact_name: nameOf(d.contact),
    })),
    moves: (moves ?? []).map((m) => {
      const deal = (Array.isArray(m.deal) ? m.deal[0] : m.deal) as { stage_id?: string; contact?: Named } | null
      return {
        id: m.id as string,
        deal_id: m.deal_id as string,
        contact_name: nameOf(deal?.contact ?? null),
        from_stage: nameOf(m.from_stage),
        to_stage: nameOf(m.to_stage) ?? '?',
        event: m.event as string,
        reason: (m.reason as string | null) ?? null,
        created_at: m.created_at as string,
        undone_at: (m.undone_at as string | null) ?? null,
        can_undo: !m.undone_at && !!deal && deal.stage_id === m.to_stage_id,
      }
    }),
    queue: (queue ?? []).map((q) => ({
      id: q.id as string,
      contact_name: nameOf(q.contact),
      cadence_name: (q.cadence_name as string | null) ?? null,
      lead_class: (q.lead_class as LeadClass | null) ?? null,
      step: q.step as number,
      due_at: q.due_at as string,
      state: q.state as string,
      send_kind: (q.send_kind as string | null) ?? null,
      reason: (q.reason as string | null) ?? null,
      updated_at: q.updated_at as string,
    })),
  }
  return NextResponse.json(body)
}
