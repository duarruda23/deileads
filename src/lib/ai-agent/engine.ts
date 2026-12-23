// Motor do atendimento por IA e da fila de follow-up. SERVER-ONLY (service role).
//
// Liga só para a conta com ai_agent_settings.enabled = true. Fluxo:
//   mensagem do cliente -> handleInbound: cancela follow-up pendente, trata "parar", pula se um humano assumiu,
//   gera a resposta (rascunho ou envio direto), ou passa para humano (tarefa para a recepção).
//   rascunho aprovado -> approveDraft: envia e agenda o passo 1 do follow-up.
//   cron a cada minuto -> processFollowupQueue: revalida cada job, decide texto livre / modelo / espera pela regra
//   da janela de 24 h (rules.decideSend) e agenda o passo seguinte.
//
// WHATSAPP_SEND_DRY_RUN=true grava as mensagens enviadas como se tivessem saído, sem chamar a Meta. É o modo da
// instalação de demonstração (nenhum número conectado).

import { randomUUID } from 'node:crypto'
import { supabaseAdmin } from '@/lib/automations/admin-client'
import { engineSendTemplate, engineSendText } from '@/lib/automations/meta-send'
import { generateReply } from './model'
import { buildConfigPrompt, buildSystemPrompt, toTurns, type AgentSettings, type HistoryMessage } from './prompt'
import { applyAfterReply, applyStageEvent, contactName, decideJobFromConfig, leadOrigins, loadAgentConfig, logDecision, scheduleFromConfig, stageInfo } from './engine-config'
import { detectLineFromConfig, forbiddenInReply } from './automation'
import type { StoredConfig } from './config-store'
import { gateInbound } from './turn'
import {
  HANDOFF_LABELS,
  cadenceStep,
  decideSend,
  detectLine,
  isOptOut,
  nextBusinessTime,
  normalizeScale,
  scaled,
  type BusinessHours,
  type HandoffReason,
} from './rules'

const db = () => supabaseAdmin()
const DRY_RUN = () => process.env.WHATSAPP_SEND_DRY_RUN === 'true'

type Settings = AgentSettings & { stage_automation: Record<string, string> }

export async function loadSettings(accountId: string): Promise<Settings | null> {
  const { data } = await db().from('ai_agent_settings').select('*').eq('account_id', accountId).maybeSingle()
  if (!data || !data.enabled) return null
  return { ...data, followup_time_scale: normalizeScale(data.followup_time_scale), stage_automation: data.stage_automation ?? {} } as Settings
}

interface Conv {
  id: string
  user_id: string
  account_id: string
  contact_id: string
  ai_line: string | null
  ai_state: string
  ai_disclosed_at: string | null
}

async function getConversation(conversationId: string): Promise<Conv | null> {
  const { data } = await db()
    .from('conversations')
    .select('id, user_id, account_id, contact_id, ai_line, ai_state, ai_disclosed_at')
    .eq('id', conversationId)
    .maybeSingle()
  return (data as Conv) ?? null
}

async function lastCustomerMessage(conversationId: string): Promise<{ id: string; created_at: string; content_text: string | null } | null> {
  const { data } = await db()
    .from('messages')
    .select('id, created_at, content_text')
    .eq('conversation_id', conversationId)
    .eq('sender_type', 'customer')
    .order('created_at', { ascending: false })
    .limit(1)
  return data?.[0] ?? null
}

async function cancelPendingFollowups(conversationId: string, reason: string) {
  await db()
    .from('followup_jobs')
    .update({ state: 'canceled', reason, updated_at: new Date().toISOString() })
    .eq('conversation_id', conversationId)
    .in('state', ['pending', 'waiting_template'])
}

/** Move o card do funil para a etapa com esse nome (melhor esforço; nunca derruba o fluxo). */
async function moveDealToStage(conv: Conv, stageName: string | undefined) {
  if (!stageName) return
  try {
    const { data: deal } = await db()
      .from('deals')
      .select('id, pipeline_id, stage_id')
      .eq('conversation_id', conv.id)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (!deal) return
    const { data: stage } = await db().from('pipeline_stages').select('id').eq('pipeline_id', deal.pipeline_id).eq('name', stageName).maybeSingle()
    if (!stage || stage.id === deal.stage_id) return
    await db().from('deals').update({ stage_id: stage.id, updated_at: new Date().toISOString() }).eq('id', deal.id)
  } catch {
    // etapa é cosmética para a IA; segue sem mover
  }
}

async function currentDealStage(conversationId: string): Promise<string | null> {
  const { data } = await db()
    .from('deals')
    .select('stage_id')
    .eq('conversation_id', conversationId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  return data?.stage_id ?? null
}

/** Envia texto ou modelo. Em modo de teste só grava a mensagem como enviada. */
export async function sendOutbound(p: {
  conv: Conv
  kind: 'text' | 'template'
  text?: string
  template?: string
  senderType: 'bot' | 'agent'
  senderId?: string | null
}): Promise<{ messageId: string }> {
  if (!DRY_RUN() && p.senderType === 'bot') {
    const r =
      p.kind === 'text'
        ? await engineSendText({ accountId: p.conv.account_id, userId: p.conv.user_id, conversationId: p.conv.id, contactId: p.conv.contact_id, text: p.text! })
        : await engineSendTemplate({
            accountId: p.conv.account_id,
            userId: p.conv.user_id,
            conversationId: p.conv.id,
            contactId: p.conv.contact_id,
            templateName: p.template!,
            language: 'pt_BR',
          })
    return { messageId: r.whatsapp_message_id }
  }
  if (!DRY_RUN()) throw new Error('envio de atendente fora do modo de teste usa a rota normal da caixa de entrada')
  const messageId = `dry-run-${randomUUID()}`
  const { error } = await db().from('messages').insert({
    conversation_id: p.conv.id,
    sender_type: p.senderType,
    sender_id: p.senderId ?? null,
    content_type: p.kind,
    content_text: p.kind === 'text' ? p.text : null,
    template_name: p.kind === 'template' ? p.template : null,
    message_id: messageId,
    status: 'sent',
  })
  if (error) throw new Error(`não gravou a mensagem: ${error.message}`)
  await db()
    .from('conversations')
    .update({
      last_message_text: p.kind === 'template' ? `[template:${p.template}]` : p.text,
      last_message_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq('id', p.conv.id)
  return { messageId }
}

async function scheduleFollowup(conv: Conv, settings: Settings, step: number, from: Date) {
  const cfg = cadenceStep(step)
  if (!cfg) return
  const scale = settings.followup_time_scale
  const due = nextBusinessTime(new Date(from.getTime() + scaled(cfg.afterMs, scale)), settings.business_hours as BusinessHours, scale)
  await db().from('followup_jobs').insert({
    account_id: conv.account_id,
    conversation_id: conv.id,
    contact_id: conv.contact_id,
    cadence: 'sem_resposta',
    step,
    due_at: due.toISOString(),
    state: 'pending',
    deal_stage_id: await currentDealStage(conv.id),
  })
}

async function isOptedOut(contactId: string): Promise<boolean> {
  const { data } = await db().from('contacts').select('opted_out_at').eq('id', contactId).maybeSingle()
  return !!data?.opted_out_at
}

export type InboundOutcome =
  | 'disabled'
  | 'opted_out'
  | 'opt_out_registered'
  | 'human_handles'
  | 'draft'
  | 'sent'
  | 'handoff'
  | 'stale'
  | 'error'

/** Mensagem nova do cliente. Nunca lança erro para quem chama (webhook/simulador). */
export async function handleInbound(p: { accountId: string; conversationId: string; messageId: string; text: string | null }): Promise<InboundOutcome> {
  try {
    const settings = await loadSettings(p.accountId)
    if (!settings) return 'disabled'
    const conv = await getConversation(p.conversationId)
    if (!conv) return 'error'

    // Qualquer resposta do cliente cancela o follow-up pendente.
    await cancelPendingFollowups(conv.id, 'cliente respondeu')

    // Instalação da Velar: segue a configuração da tela "IA de autoatendimento".
    const stored = await loadAgentConfig(p.accountId)
    if (stored) return await handleInboundConfig(p, conv, settings, stored)

    if (isOptOut(p.text)) {
      await db().from('contacts').update({ opted_out_at: new Date().toISOString() }).eq('id', conv.contact_id)
      await db().from('ai_drafts').update({ status: 'stale' }).eq('conversation_id', conv.id).eq('status', 'pending')
      return 'opt_out_registered'
    }
    if (await isOptedOut(conv.contact_id)) return 'opted_out'
    if (conv.ai_state === 'human') return 'human_handles'

    if (!conv.ai_line) {
      const line = detectLine(p.text, settings.lines, settings.default_line)
      if (line) {
        await db().from('conversations').update({ ai_line: line }).eq('id', conv.id)
        conv.ai_line = line
      }
    }

    // Rascunho anterior ainda não aprovado fica velho: a IA responde de novo com o contexto novo.
    await db().from('ai_drafts').update({ status: 'stale' }).eq('conversation_id', conv.id).eq('status', 'pending')

    const { data: history } = await db()
      .from('messages')
      .select('sender_type, content_text, content_type, template_name, created_at')
      .eq('conversation_id', conv.id)
      .order('created_at', { ascending: false })
      .limit(30)
    const turns = toTurns(((history ?? []) as (HistoryMessage & { created_at: string })[]).reverse())
    const system = buildSystemPrompt(settings, conv.ai_line, { firstReply: !conv.ai_disclosed_at })
    const reply = await generateReply({ model: settings.model, system, turns })

    // O cliente mandou outra mensagem enquanto a IA escrevia: descarta esta resposta.
    const newest = await lastCustomerMessage(conv.id)
    if (newest && newest.id !== p.messageId) {
      await db().from('ai_drafts').insert({ account_id: conv.account_id, conversation_id: conv.id, based_on_message_id: p.messageId, content: reply.ok ? reply.text : null, status: 'stale' })
      return 'stale'
    }

    if (!reply.ok) {
      await db().from('ai_drafts').insert({ account_id: conv.account_id, conversation_id: conv.id, based_on_message_id: p.messageId, status: 'error', error: reply.error })
      return 'error'
    }

    if (reply.handoff) {
      await handoffToHuman(conv, settings, reply.handoff.reason, reply.handoff.note)
    } else {
      await moveDealToStage(conv, settings.stage_automation.on_ai_reply)
    }

    if (!reply.text) return 'handoff'

    if (settings.mode === 'auto') {
      await sendOutbound({ conv, kind: 'text', text: reply.text, senderType: 'bot' })
      await db().from('ai_drafts').insert({
        account_id: conv.account_id,
        conversation_id: conv.id,
        based_on_message_id: p.messageId,
        content: reply.text,
        status: 'sent',
        handoff_reason: reply.handoff?.reason ?? null,
        handoff_note: reply.handoff?.note ?? null,
        decided_at: new Date().toISOString(),
      })
      await markDisclosed(conv)
      if (!reply.handoff) await scheduleFollowup(conv, settings, 1, new Date())
      return reply.handoff ? 'handoff' : 'sent'
    }

    await db().from('ai_drafts').insert({
      account_id: conv.account_id,
      conversation_id: conv.id,
      based_on_message_id: p.messageId,
      content: reply.text,
      status: 'pending',
      handoff_reason: reply.handoff?.reason ?? null,
      handoff_note: reply.handoff?.note ?? null,
    })
    return reply.handoff ? 'handoff' : 'draft'
  } catch (err) {
    console.error('[ai-agent] falha ao tratar mensagem:', err instanceof Error ? err.message : 'erro')
    return 'error'
  }
}

async function markDisclosed(conv: Conv) {
  if (conv.ai_disclosed_at) return
  await db().from('conversations').update({ ai_disclosed_at: new Date().toISOString() }).eq('id', conv.id)
}

async function handoffToHuman(conv: Conv, settings: Settings, reason: HandoffReason, note: string, opts: { moveStage?: boolean } = {}) {
  await db()
    .from('conversations')
    .update({ ai_state: 'human', ai_handoff_reason: reason, ai_handoff_note: note, ai_handoff_at: new Date().toISOString() })
    .eq('id', conv.id)
  await cancelPendingFollowups(conv.id, 'passado para humano')
  // Com a configuração da tela (Velar) a etapa só muda pelas regras protegidas (engine-config.applyAfterReply).
  if (opts.moveStage !== false) await moveDealToStage(conv, settings.stage_automation[`on_handoff_${reason}`] ?? settings.stage_automation.on_handoff)
  const { data: deal } = await db().from('deals').select('id').eq('conversation_id', conv.id).order('created_at', { ascending: false }).limit(1).maybeSingle()
  await db().from('tasks').insert({
    account_id: conv.account_id,
    contact_id: conv.contact_id,
    deal_id: deal?.id ?? null,
    title: `IA passou para a recepção: ${HANDOFF_LABELS[reason]}${note ? `. ${note}` : ''}`.slice(0, 300),
    due_at: new Date().toISOString(),
  })
}

/** Recepção aprova (opcionalmente editando) o rascunho. */
export async function approveDraft(p: { accountId: string; draftId: string; profileId: string; editedText?: string | null }): Promise<{ ok: boolean; error?: string }> {
  const { data: draft } = await db().from('ai_drafts').select('*').eq('id', p.draftId).eq('account_id', p.accountId).maybeSingle()
  if (!draft) return { ok: false, error: 'rascunho não encontrado' }
  if (draft.status !== 'pending') return { ok: false, error: 'este rascunho já foi decidido ou ficou velho' }
  const conv = await getConversation(draft.conversation_id)
  if (!conv) return { ok: false, error: 'conversa não encontrada' }
  const newest = await lastCustomerMessage(conv.id)
  if (newest && draft.based_on_message_id && newest.id !== draft.based_on_message_id) {
    await db().from('ai_drafts').update({ status: 'stale' }).eq('id', draft.id)
    return { ok: false, error: 'o cliente mandou mensagem nova; o rascunho ficou velho' }
  }
  // Marca antes de enviar: dois cliques não mandam duas vezes.
  const { data: claimed } = await db().from('ai_drafts').update({ status: 'sent', decided_by: p.profileId, decided_at: new Date().toISOString() }).eq('id', draft.id).eq('status', 'pending').select('id')
  if (!claimed?.length) return { ok: false, error: 'rascunho já decidido' }
  const text = (p.editedText ?? draft.content ?? '').trim()
  if (!text) return { ok: false, error: 'texto vazio' }
  try {
    await sendOutbound({ conv, kind: 'text', text, senderType: 'bot' })
  } catch (err) {
    await db().from('ai_drafts').update({ status: 'pending', decided_by: null, decided_at: null }).eq('id', draft.id)
    return { ok: false, error: err instanceof Error ? err.message : 'falha ao enviar' }
  }
  if (text !== draft.content) await db().from('ai_drafts').update({ content: text }).eq('id', draft.id)
  await markDisclosed(conv)
  const settings = await loadSettings(p.accountId)
  const fresh = await getConversation(conv.id)
  if (settings && fresh?.ai_state === 'ai' && !(await isOptedOut(conv.contact_id))) {
    await cancelPendingFollowups(conv.id, 'nova mensagem nossa')
    const stored = await loadAgentConfig(p.accountId)
    if (stored) {
      await logDecision(conv, 'reply', 'Rascunho aprovado e enviado pela recepção', {}, stored.version)
      await scheduleFromConfig(conv, stored, { step: 1, from: new Date() })
    } else await scheduleFollowup(conv, settings, 1, new Date())
  }
  return { ok: true }
}

export async function discardDraft(p: { accountId: string; draftId: string; profileId: string }) {
  await db()
    .from('ai_drafts')
    .update({ status: 'discarded', decided_by: p.profileId, decided_at: new Date().toISOString() })
    .eq('id', p.draftId)
    .eq('account_id', p.accountId)
    .eq('status', 'pending')
}

/** Humano assume (a IA para) ou devolve a conversa para a IA. */
export async function setConversationState(p: { accountId: string; conversationId: string; state: 'ai' | 'human' }) {
  const conv = await getConversation(p.conversationId)
  if (!conv || conv.account_id !== p.accountId) return { ok: false }
  await db()
    .from('conversations')
    .update(p.state === 'ai' ? { ai_state: 'ai', ai_handoff_reason: null, ai_handoff_note: null, ai_handoff_at: null } : { ai_state: 'human', ai_handoff_reason: 'pediu_pessoa', ai_handoff_at: new Date().toISOString() })
    .eq('id', conv.id)
  if (p.state === 'human') {
    await cancelPendingFollowups(conv.id, 'humano assumiu')
    await db().from('ai_drafts').update({ status: 'stale' }).eq('conversation_id', conv.id).eq('status', 'pending')
  }
  return { ok: true }
}

/** Varre a fila de follow-up. Chamado pelo cron (todas as contas) ou pelo botão da demonstração (uma conta). */
export async function processFollowupQueue(p: { now?: Date; accountId?: string; limit?: number } = {}) {
  const now = p.now ?? new Date()
  let q = db()
    .from('followup_jobs')
    .select('*')
    .in('state', ['pending', 'waiting_template'])
    .lte('due_at', now.toISOString())
    .order('due_at')
    .limit(p.limit ?? 50)
  if (p.accountId) q = q.eq('account_id', p.accountId)
  const { data: jobs } = await q
  const results: { id: string; state: string; reason?: string }[] = []
  for (const job of jobs ?? []) {
    results.push(await processJob(job, now))
  }
  return results
}

async function processJob(job: Record<string, any>, now: Date): Promise<{ id: string; state: string; reason?: string }> {
  const finish = async (state: string, extra: Record<string, unknown> = {}) => {
    await db().from('followup_jobs').update({ state, updated_at: new Date().toISOString(), ...extra }).eq('id', job.id)
    return { id: job.id, state, reason: extra.reason as string | undefined }
  }
  // Marca "enviando" antes de tudo: duas varreduras ao mesmo tempo não mandam duas vezes.
  const { data: claimed } = await db()
    .from('followup_jobs')
    .update({ state: 'sending', updated_at: new Date().toISOString() })
    .eq('id', job.id)
    .in('state', ['pending', 'waiting_template'])
    .select('id')
  if (!claimed?.length) return { id: job.id, state: 'skipped', reason: 'outra varredura pegou' }

  try {
    const settings = await loadSettings(job.account_id)
    if (!settings) return finish('skipped', { reason: 'IA desligada para a conta' })
    const conv = await getConversation(job.conversation_id)
    if (!conv) return finish('skipped', { reason: 'conversa não existe mais' })

    // Revalidação antes de enviar.
    const lastCustomer = await lastCustomerMessage(conv.id)
    if (lastCustomer && new Date(lastCustomer.created_at) > new Date(job.created_at)) return finish('canceled', { reason: 'cliente respondeu' })
    if (await isOptedOut(conv.contact_id)) return finish('skipped', { reason: 'contato pediu para sair' })
    if (conv.ai_state === 'human') return finish('skipped', { reason: 'um humano assumiu a conversa' })
    const stageNow = await currentDealStage(conv.id)
    if (job.deal_stage_id && stageNow && stageNow !== job.deal_stage_id) return finish('skipped', { reason: 'o lead mudou de etapa no funil' })

    const stored = await loadAgentConfig(job.account_id)
    if (stored) {
      const out = await decideJobFromConfig(job as never, conv, stored, now, {
        optedOut: false,
        lastCustomer: lastCustomer ? new Date(lastCustomer.created_at) : null,
        stageNow,
      })
      if (out.state !== 'send' && out.state !== 'waiting_template') {
        await logDecision(conv, 'followup_skipped', `Follow-up ${job.step} não enviado: ${out.reason}`, { reason: out.reason }, stored.version)
        return finish(out.state, { reason: out.reason })
      }
      if (out.state === 'waiting_template') {
        const extra: Record<string, unknown> = { reason: out.reason, send_kind: 'espera' }
        if (out.retryAt) Object.assign(extra, { state: 'pending', due_at: out.retryAt.toISOString() })
        return finish(out.retryAt ? 'pending' : 'waiting_template', extra)
      }
      if (out.state !== 'send') return finish('skipped', { reason: 'estado inesperado' })
      const sent =
        out.kind === 'text'
          ? await sendOutbound({ conv, kind: 'text', text: out.text, senderType: 'bot' })
          : await sendOutbound({ conv, kind: 'template', template: out.template, senderType: 'bot' })
      const r = await finish('sent', { send_kind: out.kind === 'text' ? 'texto livre (dentro da janela)' : `modelo ${out.template}`, sent_message_id: sent.messageId, reason: null })
      await logDecision(conv, 'followup_sent', `Follow-up ${job.step} enviado (${job.cadence_name ?? 'cadência'})`, { cadence: job.cadence_name, step: job.step }, stored.version)
      // Primeira mensagem da fase mensal: o lead "parou de responder" (ex.: vai para "Teve interesse, mas não agora").
      if (out.marksStopped) await applyStageEvent(conv, stored, 'parou_de_responder')
      await scheduleFromConfig(conv, stored, { step: job.step + 1, from: now, cadenceId: job.cadence })
      return r
    }

    const line = conv.ai_line ? settings.lines[conv.ai_line] : undefined
    const stepCfg = cadenceStep(job.step)
    const templates = stepCfg?.planned === 'template' ? (line?.followup_templates ?? []).slice(job.step - 3, job.step - 2) : []
    const { data: tpl } = await db().from('message_templates').select('name, status').eq('account_id', conv.account_id)
    const approved = new Set((tpl ?? []).filter((t) => String(t.status).toUpperCase() === 'APPROVED').map((t) => t.name as string))

    const decision = decideSend({
      now,
      lastCustomerMessageAt: lastCustomer ? new Date(lastCustomer.created_at) : null,
      scale: settings.followup_time_scale,
      templates,
      approvedTemplates: approved,
    })

    if (decision.kind === 'wait') return finish('waiting_template', { reason: decision.reason, send_kind: 'espera' })

    let messageId: string
    if (decision.kind === 'free_text') {
      const text = line?.followup_texts?.[job.step - 1]
      if (!text) return finish('skipped', { reason: `sem texto de follow-up para o passo ${job.step}` })
      messageId = (await sendOutbound({ conv, kind: 'text', text, senderType: 'bot' })).messageId
    } else {
      messageId = (await sendOutbound({ conv, kind: 'template', template: decision.template, senderType: 'bot' })).messageId
    }
    const r = await finish('sent', { send_kind: decision.kind === 'free_text' ? 'texto livre (dentro da janela)' : `modelo ${decision.template}`, sent_message_id: messageId, reason: null })
    if (cadenceStep(job.step + 1)) await scheduleFollowup(conv, settings, job.step + 1, now)
    return r
  } catch (err) {
    return finish('failed', { reason: (err instanceof Error ? err.message : 'erro').slice(0, 200) })
  }
}


/**
 * Atendimento pela configuração da tela (Velar). Ordem: parar/sair → já saiu → humano assumiu → palavra de passagem
 * → linha desligada → fora do horário → IA (com qualificação) → etapa → rascunho ou envio → follow-up.
 */
async function handleInboundConfig(
  p: { accountId: string; conversationId: string; messageId: string; text: string | null },
  conv: Conv,
  settings: Settings,
  stored: StoredConfig,
): Promise<InboundOutcome> {
  const cfg = stored.config
  const v = stored.version
  if (!conv.ai_line) {
    // Origem do lead (campanha, anúncio, formulário, campo "Linha") vem antes das palavras da mensagem.
    const detected = detectLineFromConfig(cfg, { origins: await leadOrigins(conv), text: p.text })
    if (detected.line) {
      await db().from('conversations').update({ ai_line: detected.line }).eq('id', conv.id)
      conv.ai_line = detected.line
      const label = cfg.lines.find((l) => l.key === detected.line)?.label ?? detected.line
      const by = detected.by === 'origem' ? 'pela origem do lead' : detected.by === 'mensagem' ? 'pela primeira mensagem' : 'linha padrão'
      await logDecision(conv, 'line', `Linha da conversa: ${label} (${by})`, { line: detected.line, by: detected.by }, v)
    }
  }
  const where = await stageInfo(conv.id)
  const gate = gateInbound(cfg, conv.ai_line, p.text, new Date(), { scale: settings.followup_time_scale, stage: where.stage, pipeline: where.pipeline })

  if (gate?.kind === 'opt_out') {
    await db().from('contacts').update({ opted_out_at: new Date().toISOString() }).eq('id', conv.contact_id)
    await db().from('ai_drafts').update({ status: 'stale' }).eq('conversation_id', conv.id).eq('status', 'pending')
    await logDecision(conv, 'opt_out', 'Paciente pediu para sair: IA e follow-up parados', {}, v)
    // "Disse claramente que não quer" é Perdido (reunião de 22/12), se a regra estiver ligada.
    await applyStageEvent(conv, stored, 'pediu_para_sair')
    return 'opt_out_registered'
  }
  if (await isOptedOut(conv.contact_id)) return 'opted_out'
  if (conv.ai_state === 'human') return 'human_handles'
  if (gate?.kind === 'human_stage') {
    await logDecision(conv, 'human_stage', gate.message, { stage: where.stage, pipeline: where.pipeline }, v)
    return 'human_handles'
  }
  if (gate?.kind === 'handoff_keyword') {
    await handoffToHuman(conv, settings, 'duvida_clinica', `Mensagem com "${gate.keyword}"`, { moveStage: false })
    await logDecision(conv, 'handoff', `Passou para a equipe: mensagem com "${gate.keyword}"`, { reason: 'duvida_clinica', label: HANDOFF_LABELS.duvida_clinica, note: gate.keyword }, v)
    return 'handoff'
  }
  if (gate?.kind === 'line_off') {
    await logDecision(conv, 'reply', 'Linha desligada: a IA não respondeu', {}, v)
    return 'disabled'
  }
  const line = cfg.lines.find((l) => l.key === conv.ai_line) ?? cfg.lines[0]
  const mode = line?.mode === 'auto' ? 'auto' : 'draft'

  await db().from('ai_drafts').update({ status: 'stale' }).eq('conversation_id', conv.id).eq('status', 'pending')

  if (gate?.kind === 'out_of_hours') {
    await logDecision(conv, 'out_of_hours', gate.message, {}, v)
    if (!gate.reply) return 'disabled'
    if (mode === 'auto') {
      await sendOutbound({ conv, kind: 'text', text: gate.reply, senderType: 'bot' })
      await db().from('ai_drafts').insert({ account_id: conv.account_id, conversation_id: conv.id, based_on_message_id: p.messageId, content: gate.reply, status: 'sent', decided_at: new Date().toISOString() })
      return 'sent'
    }
    await db().from('ai_drafts').insert({ account_id: conv.account_id, conversation_id: conv.id, based_on_message_id: p.messageId, content: gate.reply, status: 'pending' })
    return 'draft'
  }

  const { data: history } = await db()
    .from('messages')
    .select('sender_type, content_text, content_type, template_name, created_at')
    .eq('conversation_id', conv.id)
    .order('created_at', { ascending: false })
    .limit(30)
  const turns = toTurns(((history ?? []) as (HistoryMessage & { created_at: string })[]).reverse())
  const firstReply = !conv.ai_disclosed_at
  const contact = await contactName(conv.contact_id)
  const system = buildConfigPrompt(cfg, conv.ai_line, { firstReply, answers: contact.answers })
  const reply = await generateReply({ model: settings.model, system, turns, qualify: true })

  const newest = await lastCustomerMessage(conv.id)
  if (newest && newest.id !== p.messageId) {
    await db().from('ai_drafts').insert({ account_id: conv.account_id, conversation_id: conv.id, based_on_message_id: p.messageId, content: reply.ok ? reply.text : null, status: 'stale' })
    return 'stale'
  }
  if (!reply.ok) {
    await db().from('ai_drafts').insert({ account_id: conv.account_id, conversation_id: conv.id, based_on_message_id: p.messageId, status: 'error', error: reply.error })
    await logDecision(conv, 'error', `A IA não respondeu: ${reply.error}`, {}, v)
    return 'error'
  }

  // Qualificação e etapa (a passagem para humano não impede gravar o que a paciente disse).
  await applyAfterReply(conv, stored, { updates: reply.updates, firstReply, handoff: !!reply.handoff })
  if (reply.handoff) {
    await handoffToHuman(conv, settings, reply.handoff.reason, reply.handoff.note, { moveStage: false })
    await logDecision(conv, 'handoff', `Passou para a equipe: ${HANDOFF_LABELS[reply.handoff.reason]}`, { reason: reply.handoff.reason, label: HANDOFF_LABELS[reply.handoff.reason], note: reply.handoff.note }, v)
  }
  if (!reply.text) return 'handoff'

  const draftRow = {
    account_id: conv.account_id,
    conversation_id: conv.id,
    based_on_message_id: p.messageId,
    content: reply.text,
    handoff_reason: reply.handoff?.reason ?? null,
    handoff_note: reply.handoff?.note ?? null,
  }
  // Palavra proibida (ex.: "médica", ou "Laisy" na linha da Clínica): nunca sai sozinha, fica para a recepção.
  const forbidden = forbiddenInReply(reply.text, cfg, conv.ai_line)
  if (forbidden.length) {
    await db().from('ai_drafts').insert({ ...draftRow, status: 'pending' })
    await logDecision(conv, 'draft', `Resposta segurada para a recepção: escreveu ${forbidden.map((f) => `"${f}"`).join(', ')}`, { forbidden }, v)
    return reply.handoff ? 'handoff' : 'draft'
  }
  if (mode === 'auto') {
    await sendOutbound({ conv, kind: 'text', text: reply.text, senderType: 'bot' })
    await db().from('ai_drafts').insert({ ...draftRow, status: 'sent', decided_at: new Date().toISOString() })
    await markDisclosed(conv)
    await logDecision(conv, 'reply', 'IA respondeu (automática)', {}, v)
    if (!reply.handoff) await scheduleFromConfig(conv, stored, { step: 1, from: new Date() })
    return reply.handoff ? 'handoff' : 'sent'
  }
  await db().from('ai_drafts').insert({ ...draftRow, status: 'pending' })
  await logDecision(conv, 'draft', 'IA escreveu um rascunho para a recepção aprovar', {}, v)
  return reply.handoff ? 'handoff' : 'draft'
}
