import { describe, expect, it } from 'vitest'
import {
  CADENCE_SEM_RESPOSTA,
  DAY_MS,
  HOUR_MS,
  decideSend,
  detectLine,
  isBusinessTime,
  isOptOut,
  nextBusinessTime,
  scaled,
} from './rules'

const T0 = new Date('2026-12-07T13:00:00Z') // segunda, 10h em Recife
const approved = new Set(['velar_retomada'])

describe('janela de 24 h', () => {
  it('dentro da janela: texto livre', () => {
    const now = new Date(T0.getTime() + 20 * HOUR_MS)
    expect(decideSend({ now, lastCustomerMessageAt: T0, templates: ['velar_retomada'], approvedTemplates: approved })).toEqual({ kind: 'free_text' })
  })

  it('fora da janela com modelo aprovado: modelo', () => {
    const now = new Date(T0.getTime() + 2 * DAY_MS)
    expect(decideSend({ now, lastCustomerMessageAt: T0, templates: ['velar_retomada'], approvedTemplates: approved })).toEqual({
      kind: 'template',
      template: 'velar_retomada',
    })
  })

  it('fora da janela sem modelo aprovado: espera com motivo', () => {
    const now = new Date(T0.getTime() + 2 * DAY_MS)
    const r = decideSend({ now, lastCustomerMessageAt: T0, templates: ['velar_retomada'], approvedTemplates: new Set() })
    expect(r.kind).toBe('wait')
    expect(r.kind === 'wait' && r.reason).toMatch(/não está aprovado/)
  })

  it('sem mensagem do cliente: nunca é texto livre', () => {
    expect(decideSend({ now: T0, lastCustomerMessageAt: null, templates: [], approvedTemplates: approved }).kind).toBe('wait')
  })

  it('exatamente 24 h: já está fora', () => {
    const now = new Date(T0.getTime() + DAY_MS)
    expect(decideSend({ now, lastCustomerMessageAt: T0, templates: [], approvedTemplates: approved }).kind).toBe('wait')
  })

  it('com escala de demonstração a janela encolhe junto', () => {
    const scale = 0.002 // 24 h viram ~173 s
    const dentro = new Date(T0.getTime() + 100_000)
    const fora = new Date(T0.getTime() + 200_000)
    expect(decideSend({ now: dentro, lastCustomerMessageAt: T0, scale, templates: [], approvedTemplates: approved }).kind).toBe('free_text')
    expect(decideSend({ now: fora, lastCustomerMessageAt: T0, scale, templates: [], approvedTemplates: approved }).kind).toBe('wait')
  })
})

describe('cadência', () => {
  it('passos em 2 h, 20 h, 2, 5 e 10 dias; 1 e 2 dentro da janela, 3 a 5 fora', () => {
    let acc = 0
    const total: number[] = []
    for (const s of CADENCE_SEM_RESPOSTA) {
      acc += s.afterMs
      total.push(acc)
      const dec = decideSend({ now: new Date(T0.getTime() + acc), lastCustomerMessageAt: T0, templates: [], approvedTemplates: approved })
      expect(dec.kind === 'free_text' ? 'free_text' : 'template').toBe(s.planned)
    }
    expect(total).toEqual([2 * HOUR_MS, 20 * HOUR_MS, 2 * DAY_MS, 5 * DAY_MS, 10 * DAY_MS])
  })

  it('escala encurta os prazos mas nunca abaixo de 1 s', () => {
    expect(scaled(2 * HOUR_MS, 0.002)).toBe(14_400)
    expect(scaled(10, 0.001)).toBe(1000)
    expect(scaled(2 * HOUR_MS, 5)).toBe(2 * HOUR_MS) // escala inválida = tempo real
  })
})

describe('horário comercial', () => {
  const bh = { tz: 'America/Recife', days: { '1': [8, 19], '2': [8, 19], '3': [8, 19], '4': [8, 19], '5': [8, 19], '6': [8, 13] } as Record<string, [number, number]> }

  it('segunda 10h dentro, domingo fora, sábado 14h fora', () => {
    expect(isBusinessTime(T0, bh)).toBe(true)
    expect(isBusinessTime(new Date('2026-12-06T13:00:00Z'), bh)).toBe(false)
    expect(isBusinessTime(new Date('2026-12-05T17:00:00Z'), bh)).toBe(false)
  })

  it('fora do horário empurra para a próxima abertura; em demonstração não empurra', () => {
    const domingo = new Date('2026-12-06T13:00:00Z')
    expect(nextBusinessTime(domingo, bh).toISOString()).toBe('2026-12-07T11:00:00.000Z') // segunda 8h Recife
    expect(nextBusinessTime(domingo, bh, 0.01)).toEqual(domingo)
  })
})

describe('saída e linha', () => {
  it('reconhece pedido de saída e não confunde com conversa', () => {
    for (const t of ['Parar', 'sair', 'SAIR!', 'parar de receber', 'Pare']) expect(isOptOut(t)).toBe(true)
    for (const t of ['quero sair de casa cedo', 'não vou parar de usar', 'sair da dieta?']) expect(isOptOut(t)).toBe(false)
  })

  it('identifica a linha pela mensagem de entrada', () => {
    const lines = { laisy: { entry_keywords: ['Dra. Laisy'] }, clinica: { entry_keywords: ['Clínica Velar'] } }
    expect(detectLine('Olá! Quero uma avaliação com a Dra. Laisy', lines, 'clinica')).toBe('laisy')
    expect(detectLine('Oi, vi o anúncio da Clinica Velar', lines, null)).toBe('clinica')
    expect(detectLine('oi', lines, 'clinica')).toBe('clinica')
  })
})
