// Chamada ao Claude para gerar UMA resposta de atendimento (ou a passagem para humano). SERVER-ONLY.
// Chave só em ANTHROPIC_API_KEY. Sem a chave, não chama nada.
// Uma chamada por mensagem do cliente, sem loop: a única ferramenta (transferir_para_humano) não devolve resultado
// ao modelo; o sistema executa a passagem e a recepção continua.

import Anthropic from '@anthropic-ai/sdk'
import { HANDOFF_REASONS, isHandoffReason, type HandoffReason } from './rules'
import { PRAZO_OPTIONS } from './config'
import type { LeadAnswers } from './automation'

export type ModelReply =
  | { ok: true; text: string; handoff: { reason: HandoffReason; note: string } | null; updates: LeadAnswers }
  | { ok: false; error: string }

// Grava no lead o que a pessoa disse (IA qualificatória). Todos os campos opcionais: só manda o que soube agora.
const UPDATE_LEAD_TOOL: Anthropic.Beta.BetaTool = {
  name: 'atualizar_lead',
  description:
    'Grava no cadastro do lead o que a pessoa acabou de informar: procedimento de interesse, cidade, prazo, se já fez antes, investimento, preferência de dia e turno, ou o motivo de desqualificação. Mande só os campos que a pessoa disse nesta conversa.',
  input_schema: {
    type: 'object',
    properties: {
      procedimento: { type: 'string', description: 'Procedimento ou o que quer melhorar, nas palavras da pessoa.' },
      cidade: { type: 'string', description: 'Cidade e, se disse, bairro.' },
      prazo: { type: 'string', enum: [...PRAZO_OPTIONS], description: 'Para quando pensa em fazer.' },
      ja_fez: { type: 'boolean', description: 'Se já fez esse procedimento antes.' },
      investimento: { type: 'string', description: 'Faixa de investimento ou se já conhece o valor.' },
      preferencia_agenda: { type: 'string', description: 'Melhor dia e turno para a avaliação, ex.: "terça à tarde".' },
      desqualificado: { type: 'string', description: 'Motivo, se a pessoa se encaixa em um motivo de desqualificação.' },
    },
    additionalProperties: false,
  },
}

function parseUpdates(input: unknown): LeadAnswers {
  const i = (input ?? {}) as Record<string, unknown>
  const s = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 300) : undefined)
  const out: LeadAnswers = {}
  if (s(i.procedimento)) out.procedimento = s(i.procedimento)
  if (s(i.cidade)) out.cidade = s(i.cidade)
  if (typeof i.prazo === 'string' && (PRAZO_OPTIONS as readonly string[]).includes(i.prazo)) out.prazo = i.prazo
  if (typeof i.ja_fez === 'boolean') out.ja_fez = i.ja_fez
  if (s(i.investimento)) out.investimento = s(i.investimento)
  if (s(i.preferencia_agenda)) out.preferencia_agenda = s(i.preferencia_agenda)
  if (s(i.desqualificado)) out.desqualificado = s(i.desqualificado)
  return out
}

const HANDOFF_TOOL: Anthropic.Beta.BetaTool = {
  name: 'transferir_para_humano',
  description:
    'Passa a conversa para a recepção humana. Use quando a pessoa quiser agendar, tiver dúvida clínica, reclamar, pedir para falar com uma pessoa ou o assunto fugir do atendimento.',
  strict: true,
  input_schema: {
    type: 'object',
    properties: {
      motivo: { type: 'string', enum: [...HANDOFF_REASONS], description: 'Motivo da passagem.' },
      nota: { type: 'string', description: 'Nota curta para a recepção: o que a pessoa quer, dia e turno se disse.' },
    },
    required: ['motivo', 'nota'],
    additionalProperties: false,
  },
}

let client: Anthropic | null = null

export async function generateReply(p: {
  model: string
  system: string
  turns: { role: 'user' | 'assistant'; content: string }[]
  /** Liga a ferramenta atualizar_lead (IA qualificatória). */
  qualify?: boolean
}): Promise<ModelReply> {
  if (!process.env.ANTHROPIC_API_KEY) return { ok: false, error: 'ANTHROPIC_API_KEY não configurada' }
  if (p.turns.length === 0 || p.turns[p.turns.length - 1].role !== 'user') return { ok: false, error: 'nada para responder' }
  client ??= new Anthropic()
  try {
    // A IA pode chamar atualizar_lead e parar esperando o resultado: devolvemos "gravado" e ela continua até
    // escrever a mensagem para a paciente (no máximo 3 voltas).
    const messages: Anthropic.Beta.BetaMessageParam[] = p.turns.map((t) => ({ role: t.role, content: t.content }))
    let text = ''
    let handoff: { reason: HandoffReason; note: string } | null = null
    let updates: LeadAnswers = {}
    for (let round = 0; round < 3; round++) {
      const res = await client.beta.messages.create({
        model: p.model,
        max_tokens: 1024,
        system: p.system,
        messages,
        tools: p.qualify ? [HANDOFF_TOOL, UPDATE_LEAD_TOOL] : [HANDOFF_TOOL],
        tool_choice: { type: 'auto' },
        // Conversa curta de WhatsApp: esforço baixo responde rápido e basta.
        output_config: { effort: 'low' },
        // Se o modelo recusar por política, a API refaz com o modelo de reserva na mesma chamada.
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
      })
      if (res.stop_reason === 'refusal') return { ok: false, error: 'o modelo recusou responder' }
      const results: Anthropic.Beta.BetaToolResultBlockParam[] = []
      for (const block of res.content) {
        if (block.type === 'text') text += block.text
        if (block.type === 'tool_use' && block.name === HANDOFF_TOOL.name) {
          const input = block.input as { motivo?: unknown; nota?: unknown }
          handoff = {
            reason: isHandoffReason(input.motivo) ? input.motivo : 'fora_do_escopo',
            note: typeof input.nota === 'string' ? input.nota.slice(0, 500) : '',
          }
          results.push({ type: 'tool_result', tool_use_id: block.id, content: 'A conversa foi passada para a equipe da clínica.' })
        }
        if (block.type === 'tool_use' && block.name === UPDATE_LEAD_TOOL.name) {
          updates = { ...updates, ...parseUpdates(block.input) }
          results.push({ type: 'tool_result', tool_use_id: block.id, content: 'Gravado no cadastro do lead. Agora escreva a mensagem para a paciente.' })
        }
      }
      if (res.stop_reason !== 'tool_use' || !results.length || (handoff && text.trim())) break
      messages.push({ role: 'assistant', content: res.content as Anthropic.Beta.BetaContentBlockParam[] })
      messages.push({ role: 'user', content: results })
    }
    text = text.trim()
    if (!text && !handoff) return { ok: false, error: 'resposta vazia do modelo' }
    return { ok: true, text, handoff, updates }
  } catch (err) {
    if (err instanceof Anthropic.RateLimitError) return { ok: false, error: 'limite de uso da IA, tente de novo' }
    if (err instanceof Anthropic.AuthenticationError) return { ok: false, error: 'chave da IA recusada' }
    if (err instanceof Anthropic.APIError) return { ok: false, error: `IA respondeu ${err.status ?? 'erro'}` }
    return { ok: false, error: 'falha de rede ao chamar a IA' }
  }
}
