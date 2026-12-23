// Parte do motor que segue a configuração da tela "IA de autoatendimento": qualificação, mudança de etapa com
// registro e desfazer, follow-up por cadência e registro das decisões. SERVER-ONLY (service role).
// Só vale na instalação da Velar (IS_VELAR); fora dela o motor segue o fluxo da fase 0 (engine.ts).
import { supabaseAdmin } from '@/lib/automations/admin-client'
import { IS_VELAR } from '@/lib/brand'
import { readConfig, type StoredConfig } from './config-store'
import { cadenceLimit, cadenceSteps, type AgentConfig, type LeadClass, type StageEvent } from './config'
import { decideFollowup, decideStageMove, describeEvent, humanStageReason, type LeadAnswers } from './automation'
import { planAfterReply, planNextFollowup, type AfterReplyPlan } from './turn'

const db = () => supabaseAdmin()

export interface ConvRef {
  id: string
  account_id: string
  contact_id: string
}

/** Configuração da tela, ou null quando o motor deve seguir o fluxo antigo. */
export async function loadAgentConfig(accountId: string): Promise<StoredConfig | null> {
  if (!IS_VELAR) return null
  return readConfig(db(), accountId)
}

export async function logDecision(conv: ConvRef, kind: string, summary: string, detail: Record<string, unknown> = {}, version?: number) {
  try {
    await db().from('ai_decision_log').insert({
      account_id: conv.account_id,
      conversation_id: conv.id,
      contact_id: conv.contact_id,
      kind,
      summary: summary.slice(0, 500),
      detail,
      config_version: version ?? null,
    })
  } catch {
    // registro é auxiliar; nunca derruba o atendimento
  }
}

interface DealRef {
  id: string
  pipeline_id: string
  stage_id: string
}

async function dealOf(conversationId: string): Promise<DealRef | null> {
  const { data } = await db().from('deals').select('id, pipeline_id, stage_id').eq('conversation_id', conversationId).order('created_at', { ascending: false }).limit(1).maybeSingle()
  return (data as DealRef) ?? null
}

/** Etapa e funil do card da conversa (para as regras de etapa da equipe). */
export async function stageInfo(conversationId: string): Promise<{ deal: DealRef | null; stage: string | null; pipeline: string | null }> {
  const deal = await dealOf(conversationId)
  if (!deal) return { deal: null, stage: null, pipeline: null }
  const [{ data: st }, { data: pipe }] = await Promise.all([
    db().from('pipeline_stages').select('name').eq('id', deal.stage_id).maybeSingle(),
    db().from('pipelines').select('name').eq('id', deal.pipeline_id).maybeSingle(),
  ])
  return { deal, stage: (st?.name as string) ?? null, pipeline: (pipe?.name as string) ?? null }
}

/** Campos do lead que dizem de onde ele veio (usados para escolher a linha da conversa). */
const ORIGIN_FIELDS = ['Linha', 'Origem: campanha', 'Origem: conjunto', 'Origem: anúncio', 'Origem: formulário']

/** Textos de origem do lead: campanha do card e os campos de origem do contato. */
export async function leadOrigins(conv: ConvRef): Promise<string[]> {
  const out: string[] = []
  try {
    const { data: deal } = await db().from('deals').select('campaign_ref, title').eq('conversation_id', conv.id).order('created_at', { ascending: false }).limit(1).maybeSingle()
    if (deal?.campaign_ref) out.push(String(deal.campaign_ref))
    const { data: fields } = await db().from('custom_fields').select('id, field_name').eq('account_id', conv.account_id).in('field_name', ORIGIN_FIELDS)
    const ids = (fields ?? []).map((f) => f.id as string)
    if (ids.length) {
      const { data: values } = await db().from('contact_custom_values').select('custom_field_id, value').eq('contact_id', conv.contact_id).in('custom_field_id', ids)
      // "Linha" primeiro: é a escolha explícita da equipe.
      const linhaId = (fields ?? []).find((f) => f.field_name === 'Linha')?.id
      for (const v of (values ?? []).sort((a, b) => Number(b.custom_field_id === linhaId) - Number(a.custom_field_id === linhaId))) {
        if (v.value) out.push(String(v.value))
      }
    }
  } catch {
    // sem origem: a linha sai da mensagem ou do padrão
  }
  return out
}

/** Uma pessoa já moveu este lead de etapa? (histórico com usuário; movimentos da IA ficam sem usuário). */
async function movedByHuman(dealId: string): Promise<boolean> {
  const { data } = await db().from('deal_stage_history').select('id').eq('deal_id', dealId).not('from_stage_id', 'is', null).not('moved_by_user_id', 'is', null).limit(1)
  return !!data?.length
}

export async function contactName(contactId: string): Promise<{ name: string; answers: LeadAnswers; klass: LeadClass | null }> {
  const { data } = await db().from('contacts').select('name, ai_answers, ai_class').eq('id', contactId).maybeSingle()
  const name = String(data?.name ?? '').replace(/\s*\(exemplo\)\s*$/, '').split(/\s+/)[0] ?? ''
  return { name, answers: (data?.ai_answers as LeadAnswers) ?? {}, klass: (data?.ai_class as LeadClass | null) ?? null }
}

/**
 * Depois da resposta da IA: grava as respostas e a pontuação no lead e aplica as mudanças de etapa permitidas
 * (cada uma registrada em ai_stage_moves, com tarefa para a recepção quando a regra pede). Devolve a etapa final.
 */
export async function applyAfterReply(
  conv: ConvRef,
  stored: StoredConfig,
  p: { updates: LeadAnswers; firstReply: boolean; handoff: boolean },
): Promise<{ plan: AfterReplyPlan; stageName: string | null } | null> {
  try {
    const cfg = stored.config
    const contact = await contactName(conv.contact_id)
    const deal = await dealOf(conv.id)
    let stages: { id: string; name: string }[] = []
    if (deal) {
      const { data } = await db().from('pipeline_stages').select('id, name, position').eq('pipeline_id', deal.pipeline_id).order('position')
      stages = (data ?? []) as { id: string; name: string }[]
    }
    const current = stages.find((s) => s.id === deal?.stage_id)?.name ?? null
    const plan = planAfterReply(cfg, {
      stage: current,
      stagesInPipeline: stages.map((s) => s.name),
      movedByHuman: deal ? await movedByHuman(deal.id) : true,
      answersBefore: contact.answers,
      updates: p.updates,
      firstReply: p.firstReply,
      handoff: p.handoff,
    })

    const changedAnswers = Object.keys(p.updates).length > 0
    if (changedAnswers || plan.score.klass !== contact.klass) {
      await db()
        .from('contacts')
        .update({ ai_answers: plan.answers, ai_score: plan.score.score, ai_class: plan.score.klass, ai_qualified_at: new Date().toISOString() })
        .eq('id', conv.contact_id)
      await logDecision(
        conv,
        'qualify',
        `Pontuação ${plan.score.score} (${plan.score.klass})${plan.score.missing.length ? `; falta: ${plan.score.missing.join(', ')}` : '; qualificação completa'}`,
        { score: plan.score.score, klass: plan.score.klass, updates: p.updates, matched: plan.score.matched.map((m) => m.label) },
        stored.version,
      )
    }

    if (deal) {
      let fromId = deal.stage_id
      for (const s of plan.steps) {
        if (!s.moved || !s.to) continue
        const to = stages.find((x) => x.name === s.to)
        if (!to) continue
        // Só move se o lead ainda está onde a IA viu (ninguém mexeu no meio).
        const { data: moved } = await db().from('deals').update({ stage_id: to.id, updated_at: new Date().toISOString() }).eq('id', deal.id).eq('stage_id', fromId).select('id')
        if (!moved?.length) break
        await db().from('ai_stage_moves').insert({
          account_id: conv.account_id,
          deal_id: deal.id,
          conversation_id: conv.id,
          from_stage_id: fromId,
          to_stage_id: to.id,
          event: s.event,
          rule_id: s.rule_id ?? null,
          reason: s.loss_reason ? `${s.reason} Motivo de perda: ${s.loss_reason}.` : s.reason,
        })
        if (s.task) {
          await db().from('tasks').insert({
            account_id: conv.account_id,
            contact_id: conv.contact_id,
            deal_id: deal.id,
            title: `${s.task}${plan.answers.preferencia_agenda ? ` (preferência: ${plan.answers.preferencia_agenda})` : ''}`.slice(0, 300),
            due_at: new Date().toISOString(),
          })
        }
        await logDecision(conv, 'stage', `Feito pela IA: ${describeEvent(s.event)} → ${s.to}`, { to_stage: s.to, event: s.event, reason: s.reason, loss_reason: s.loss_reason ?? null }, stored.version)
        fromId = to.id
      }
    }
    return { plan, stageName: plan.stage }
  } catch (err) {
    await logDecision(conv, 'error', `Falha ao qualificar ou mudar etapa: ${err instanceof Error ? err.message : 'erro'}`, {}, stored.version)
    return null
  }
}

async function sentStepsOf(contactId: string): Promise<number> {
  const { count } = await db().from('followup_jobs').select('id', { count: 'exact', head: true }).eq('contact_id', contactId).eq('state', 'sent')
  return count ?? 0
}

async function approvedTemplates(accountId: string): Promise<Set<string>> {
  const { data } = await db().from('message_templates').select('name, status').eq('account_id', accountId)
  return new Set((data ?? []).filter((t) => String(t.status).toUpperCase() === 'APPROVED').map((t) => t.name as string))
}

async function lastCustomerAt(conversationId: string): Promise<Date | null> {
  const { data } = await db().from('messages').select('created_at').eq('conversation_id', conversationId).eq('sender_type', 'customer').order('created_at', { ascending: false }).limit(1)
  return data?.[0]?.created_at ? new Date(data[0].created_at as string) : null
}

/** Agenda o próximo passo de follow-up pela cadência da configuração. */
export async function scheduleFromConfig(conv: ConvRef, stored: StoredConfig, p: { step: number; from: Date; cadenceId?: string | null }) {
  const cfg = stored.config
  const contact = await contactName(conv.contact_id)
  const { deal, stage: stageName, pipeline } = await stageInfo(conv.id)
  const human = humanStageReason(cfg, { stage: stageName, pipeline })
  if (human) {
    await logDecision(conv, 'followup_skipped', `Follow-up não agendado: ${human}`, { reason: human }, stored.version)
    return
  }
  const plan = planNextFollowup(cfg, {
    stage: stageName,
    klass: contact.klass,
    from: p.from,
    lastCustomerAt: await lastCustomerAt(conv.id),
    step: p.step,
    stepsSentToLead: await sentStepsOf(conv.contact_id),
    scale: stored.scale,
    approvedTemplates: await approvedTemplates(conv.account_id),
    vars: { nome: contact.name, procedimento: contact.answers.procedimento ? String(contact.answers.procedimento) : '' },
    cadenceId: p.cadenceId,
  })
  if (!plan) {
    if (p.step > 1) await finishCadence(conv, stored)
    return
  }
  await db().from('followup_jobs').insert({
    account_id: conv.account_id,
    conversation_id: conv.id,
    contact_id: conv.contact_id,
    cadence: plan.cadenceId,
    cadence_name: plan.cadence,
    lead_class: contact.klass,
    step: plan.step,
    due_at: plan.dueAt.toISOString(),
    state: 'pending',
    deal_stage_id: deal?.stage_id ?? null,
  })
  await logDecision(
    conv,
    'followup_scheduled',
    `Follow-up ${plan.step} agendado (${plan.cadence}), dia ${Math.round(plan.day * 10) / 10} sem resposta`,
    { cadence: plan.cadence, step: plan.step, due_at: plan.dueAt.toISOString(), note: plan.note, marks_stopped: plan.marksStopped },
    stored.version,
  )
}

/** Cadência terminou sem resposta: aplica a regra "follow-up encerrado". */
async function finishCadence(conv: ConvRef, stored: StoredConfig) {
  await applyStageEvent(conv, stored, 'followup_encerrado')
}

/**
 * Aplica uma regra de etapa fora da resposta da IA (follow-up encerrado, parou de responder, pediu para sair),
 * com registro em ai_stage_moves e no histórico de decisões. Melhor esforço: nunca derruba o fluxo.
 */
export async function applyStageEvent(conv: ConvRef, stored: StoredConfig, event: StageEvent): Promise<string | null> {
  try {
    const deal = await dealOf(conv.id)
    if (!deal) return null
    const { data } = await db().from('pipeline_stages').select('id, name, position').eq('pipeline_id', deal.pipeline_id).order('position')
    const stages = (data ?? []) as { id: string; name: string }[]
    const stageName = stages.find((s) => s.id === deal.stage_id)?.name ?? null
    const contact = await contactName(conv.contact_id)
    const d = decideStageMove(event, { currentStage: stageName, stagesInPipeline: stages.map((s) => s.name), movedByHuman: await movedByHuman(deal.id), klass: contact.klass }, stored.config)
    if (!d.move) {
      await logDecision(conv, 'stage_kept', `${describeEvent(event)}; etapa mantida: ${d.reason}`, { event, reason: d.reason }, stored.version)
      return null
    }
    const to = stages.find((s) => s.name === d.to)
    if (!to) return null
    const { data: moved } = await db().from('deals').update({ stage_id: to.id, updated_at: new Date().toISOString() }).eq('id', deal.id).eq('stage_id', deal.stage_id).select('id')
    if (!moved?.length) return null
    await db().from('ai_stage_moves').insert({
      account_id: conv.account_id,
      deal_id: deal.id,
      conversation_id: conv.id,
      from_stage_id: deal.stage_id,
      to_stage_id: to.id,
      event,
      rule_id: d.rule.id,
      reason: d.rule.loss_reason ? `${d.reason} Motivo de perda: ${d.rule.loss_reason}.` : d.reason,
    })
    await logDecision(conv, 'stage', `Feito pela IA: ${describeEvent(event)} → ${d.to}`, { to_stage: d.to, event, loss_reason: d.rule.loss_reason ?? null }, stored.version)
    return d.to
  } catch (err) {
    await logDecision(conv, 'error', `Falha ao mudar etapa (${describeEvent(event)}): ${err instanceof Error ? err.message : 'erro'}`, {}, stored.version)
    return null
  }
}

export type JobOutcome =
  | { state: 'canceled' | 'skipped'; reason: string }
  | { state: 'waiting_template'; reason: string; retryAt?: Date }
  | { state: 'send'; kind: 'text'; text: string; marksStopped: boolean }
  | { state: 'send'; kind: 'template'; template: string; marksStopped: boolean }

/** Decide o que fazer com um passo vencido, pela configuração (sem enviar). */
export async function decideJobFromConfig(
  job: { step: number; cadence: string | null; created_at: string; deal_stage_id: string | null },
  conv: ConvRef & { ai_state: string },
  stored: StoredConfig,
  now: Date,
  ctx: { optedOut: boolean; lastCustomer: Date | null; stageNow: string | null },
): Promise<JobOutcome> {
  const cfg: AgentConfig = stored.config
  const cadence = cfg.followup.cadences.find((c) => c.id === job.cadence)
  const step = cadence ? cadenceSteps(cadence)[job.step - 1] : undefined
  if (!cadence || !cadence.enabled || !step) return { state: 'skipped', reason: 'a cadência ou o passo não existe mais na configuração' }
  const info = await stageInfo(conv.id)
  const human = humanStageReason(cfg, { stage: info.stage, pipeline: info.pipeline })
  if (human) return { state: 'skipped', reason: human }
  const marksStopped = step.enters_phase && !!cadence.phases?.[step.phase]?.marks_stopped
  const contact = await contactName(conv.contact_id)
  const d = decideFollowup({
    now,
    optedOut: ctx.optedOut,
    humanHandles: conv.ai_state === 'human',
    customerRepliedSinceScheduled: !!ctx.lastCustomer && ctx.lastCustomer > new Date(job.created_at),
    stageChangedSinceScheduled: !!job.deal_stage_id && !!ctx.stageNow && ctx.stageNow !== job.deal_stage_id,
    stepsSentToLead: await sentStepsOf(conv.contact_id),
    maxStepsPerLead: cadenceLimit(cadence, cfg.followup),
    hours: cfg.hours,
    scale: stored.scale,
    lastCustomerMessageAt: ctx.lastCustomer,
    step,
    approvedTemplates: await approvedTemplates(conv.account_id),
    vars: { nome: contact.name, procedimento: contact.answers.procedimento ? String(contact.answers.procedimento) : '' },
  })
  if (d.action === 'cancel') return { state: 'canceled', reason: d.reason }
  if (d.action === 'skip') return { state: 'skipped', reason: d.reason }
  if (d.action === 'wait') return { state: 'waiting_template', reason: d.reason, retryAt: d.retryAt }
  if (d.send.kind === 'template') return { state: 'send', kind: 'template', template: d.send.template, marksStopped }
  return { state: 'send', kind: 'text', text: d.text ?? '', marksStopped }
}
