// Chamada ao Claude para gerar UMA resposta de atendimento (ou a passagem para humano). SERVER-ONLY.
// Chave só em ANTHROPIC_API_KEY. Sem a chave, não chama nada.
// Uma chamada por mensagem do cliente, sem loop: a única ferramenta (transferir_para_humano) não devolve resultado
// ao modelo; o sistema executa a passagem e a recepção continua.

import Anthropic from '@anthropic-ai/sdk'
import { HANDOFF_REASONS, isHandoffReason, type HandoffReason } from './rules'

export type ModelReply =
  | { ok: true; text: string; handoff: { reason: HandoffReason; note: string } | null }
  | { ok: false; error: string }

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
}): Promise<ModelReply> {
  if (!process.env.ANTHROPIC_API_KEY) return { ok: false, error: 'ANTHROPIC_API_KEY não configurada' }
  if (p.turns.length === 0 || p.turns[p.turns.length - 1].role !== 'user') return { ok: false, error: 'nada para responder' }
  client ??= new Anthropic()
  try {
    const res = await client.beta.messages.create({
      model: p.model,
      max_tokens: 1024,
      system: p.system,
      messages: p.turns,
      tools: [HANDOFF_TOOL],
      tool_choice: { type: 'auto' },
      // Conversa curta de WhatsApp: esforço baixo responde rápido e basta.
      output_config: { effort: 'low' },
      // Se o modelo recusar por política, a API refaz com o modelo de reserva na mesma chamada.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
    })
    if (res.stop_reason === 'refusal') return { ok: false, error: 'o modelo recusou responder' }
    let text = ''
    let handoff: { reason: HandoffReason; note: string } | null = null
    for (const block of res.content) {
      if (block.type === 'text') text += block.text
      if (block.type === 'tool_use' && block.name === HANDOFF_TOOL.name) {
        const input = block.input as { motivo?: unknown; nota?: unknown }
        handoff = {
          reason: isHandoffReason(input.motivo) ? input.motivo : 'fora_do_escopo',
          note: typeof input.nota === 'string' ? input.nota.slice(0, 500) : '',
        }
      }
    }
    text = text.trim()
    if (!text && !handoff) return { ok: false, error: 'resposta vazia do modelo' }
    return { ok: true, text, handoff }
  } catch (err) {
    if (err instanceof Anthropic.RateLimitError) return { ok: false, error: 'limite de uso da IA, tente de novo' }
    if (err instanceof Anthropic.AuthenticationError) return { ok: false, error: 'chave da IA recusada' }
    if (err instanceof Anthropic.APIError) return { ok: false, error: `IA respondeu ${err.status ?? 'erro'}` }
    return { ok: false, error: 'falha de rede ao chamar a IA' }
  }
}
