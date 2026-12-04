// Simulador de paciente para a demonstração (nenhum número de WhatsApp conectado). SERVER-ONLY.
// Grava a mensagem como se tivesse chegado pelo webhook (message_id "sim-...") e passa pelo mesmo motor
// (handleInbound). Leads criados aqui são fictícios: telefone com DDD 00, que não existe.

import { randomInt, randomUUID } from 'node:crypto'
import { supabaseAdmin } from '@/lib/automations/admin-client'
import { handleInbound, type InboundOutcome } from './engine'

const db = () => supabaseAdmin()

/** Telefone fictício: 55 + DDD 00 (não existe no Brasil) + 9 dígitos. */
export function fakePhone(): string {
  return `55009${String(randomInt(0, 100_000_000)).padStart(8, '0')}`
}

export async function createFictitiousLead(p: { accountId: string; authUserId: string; name: string }): Promise<{ conversationId: string } | { error: string }> {
  const { data: contact, error: e1 } = await db()
    .from('contacts')
    .insert({ account_id: p.accountId, user_id: p.authUserId, phone: fakePhone(), name: `${p.name.trim().slice(0, 60)} (exemplo)` })
    .select('id')
    .single()
  if (e1 || !contact) return { error: `contato: ${e1?.message ?? '?'}` }
  const { data: conv, error: e2 } = await db()
    .from('conversations')
    .insert({ account_id: p.accountId, user_id: p.authUserId, contact_id: contact.id, status: 'open' })
    .select('id')
    .single()
  if (e2 || !conv) return { error: `conversa: ${e2?.message ?? '?'}` }

  const { data: pipe } = await db().from('pipelines').select('id').eq('account_id', p.accountId).eq('is_default', true).maybeSingle()
  if (pipe) {
    const { data: stage } = await db().from('pipeline_stages').select('id').eq('pipeline_id', pipe.id).order('position').limit(1).maybeSingle()
    if (stage) {
      await db().from('deals').insert({
        account_id: p.accountId,
        user_id: p.authUserId,
        pipeline_id: pipe.id,
        stage_id: stage.id,
        contact_id: contact.id,
        conversation_id: conv.id,
        title: `${p.name.trim().slice(0, 60)} (exemplo)`,
        currency: 'BRL',
        source: 'whatsapp',
      })
    }
  }
  return { conversationId: conv.id }
}

export async function simulateInbound(p: { accountId: string; conversationId: string; text: string }): Promise<{ outcome: InboundOutcome } | { error: string }> {
  const text = p.text.trim().slice(0, 2000)
  if (!text) return { error: 'mensagem vazia' }
  const { data: conv } = await db().from('conversations').select('id, account_id, unread_count').eq('id', p.conversationId).maybeSingle()
  if (!conv || conv.account_id !== p.accountId) return { error: 'conversa não encontrada' }
  const { data: msg, error } = await db()
    .from('messages')
    .insert({ conversation_id: conv.id, sender_type: 'customer', content_type: 'text', content_text: text, message_id: `sim-${randomUUID()}`, status: 'delivered' })
    .select('id')
    .single()
  if (error || !msg) return { error: `mensagem: ${error?.message ?? '?'}` }
  await db()
    .from('conversations')
    .update({ last_message_text: text, last_message_at: new Date().toISOString(), unread_count: (conv.unread_count ?? 0) + 1, updated_at: new Date().toISOString() })
    .eq('id', conv.id)
  const outcome = await handleInbound({ accountId: p.accountId, conversationId: conv.id, messageId: msg.id, text })
  return { outcome }
}
