import { describe, expect, it } from 'vitest'
import { buildSystemPrompt } from './prompt'

const settings = {
  persona_prompt: 'Você é a Lizie.',
  lines: {
    clinica: { label: 'Clínica', rules: 'Informa preço.', price_table: [{ item: 'Botox (com a equipe)', price: 'a partir de R$ 1.000' }] },
    laisy: { label: 'Dra. Laisy', rules: 'Não passa preço.', price_table: [] },
  },
}

describe('buildSystemPrompt: tabela de preços', () => {
  it('inclui a tabela da linha Clínica', () => {
    const p = buildSystemPrompt(settings, 'clinica', { firstReply: false })
    expect(p).toContain('<tabela_de_precos>')
    expect(p).toContain('Botox (com a equipe): a partir de R$ 1.000')
  })
  it('não inclui tabela na linha da Dra. Laisy', () => {
    const p = buildSystemPrompt(settings, 'laisy', { firstReply: false })
    expect(p).not.toContain('<tabela_de_precos>')
    expect(p).not.toContain('R$ 1.000')
  })
})
