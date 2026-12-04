// Monta o system prompt do atendimento: persona da conta (ai_agent_settings.persona_prompt) + regras da linha da
// conversa + regras fixas que valem para qualquer conta (formato, passagem para humano, nada de diagnóstico).
// Puro: testado em prompt.test.ts.

export interface LineConfig {
  label?: string
  entry_keywords?: string[]
  /** Regras específicas da linha (ex.: "informa o preço da tabela" ou "não passa preço"). */
  rules?: string
  /** Tabela de preços da linha, trocável sem mexer nas regras. Vazia ou ausente: a IA não passa preço. */
  price_table?: { item: string; price: string }[]
  /** Aviso mostrado na tela junto da tabela (ex.: "a confirmar com a tabela do Weverthon"). */
  price_note?: string
  followup_texts?: string[]
  followup_templates?: string[]
}

export interface AgentSettings {
  account_id: string
  enabled: boolean
  mode: 'draft' | 'auto'
  model: string
  persona_prompt: string
  lines: Record<string, LineConfig>
  default_line: string | null
  followup_time_scale: number
  business_hours: Record<string, unknown>
}

const FIXED_RULES = `<regras_do_sistema>
- Responda em português do Brasil, em UMA mensagem curta de WhatsApp (no máximo 3 frases), sem listas numeradas e sem markdown.
- Nunca faça diagnóstico, nunca prescreva e nunca prometa resultado.
- Nunca invente preço, horário livre, chave PIX, link de pagamento ou informação que não esteja neste prompt. Se não souber, diga que a recepção confirma.
- Quando a pessoa quiser agendar, tiver dúvida clínica, reclamar, pedir para falar com uma pessoa, ou o assunto fugir do atendimento, chame a ferramenta transferir_para_humano com o motivo e uma nota curta para a recepção. Você pode escrever junto uma frase curta avisando que a equipe vai continuar o atendimento.
- Para agendar, você só coleta o dia e o turno de preferência e passa para a recepção. Você não marca horário.
</regras_do_sistema>`

export function buildSystemPrompt(s: Pick<AgentSettings, 'persona_prompt' | 'lines'>, line: string | null, opts: { firstReply: boolean }): string {
  const cfg = line ? s.lines[line] : undefined
  const parts = [s.persona_prompt.trim()]
  if (cfg) {
    const prices = (cfg.price_table ?? []).filter((p) => p.item && p.price)
    const table = prices.length
      ? `\n<tabela_de_precos>\n${prices.map((p) => `- ${p.item}: ${p.price}`).join('\n')}\n</tabela_de_precos>\nUse só estes valores. Procedimento fora da tabela: diga que a recepção confirma o valor.`
      : ''
    parts.push(`<linha_da_conversa nome="${cfg.label ?? line}">\n${(cfg.rules ?? '').trim()}${table}\n</linha_da_conversa>`)
  }
  parts.push(FIXED_RULES)
  if (opts.firstReply) {
    parts.push(
      '<primeira_resposta>Esta é a sua primeira resposta nesta conversa. Comece avisando, de forma natural e curta, que este é o atendimento virtual da clínica e que a equipe acompanha a conversa.</primeira_resposta>',
    )
  }
  return parts.filter(Boolean).join('\n\n')
}

/** Histórico da conversa no formato de turnos alternados exigido pela API (cliente = user, nós = assistant). */
export interface HistoryMessage {
  sender_type: 'customer' | 'agent' | 'bot'
  content_text: string | null
  content_type: string
  template_name?: string | null
}

export function toTurns(history: HistoryMessage[]): { role: 'user' | 'assistant'; content: string }[] {
  const turns: { role: 'user' | 'assistant'; content: string }[] = []
  for (const m of history) {
    const role = m.sender_type === 'customer' ? 'user' : 'assistant'
    const text =
      m.content_text?.trim() ||
      (m.content_type === 'template' ? `[modelo enviado: ${m.template_name ?? '?'}]` : m.content_type !== 'text' ? `[${m.content_type}]` : '')
    if (!text) continue
    const last = turns[turns.length - 1]
    if (last && last.role === role) last.content += `\n${text}`
    else turns.push({ role, content: text })
  }
  // A API exige começar pelo usuário e terminar no usuário (é a mensagem a responder).
  while (turns.length && turns[0].role !== 'user') turns.shift()
  return turns
}
