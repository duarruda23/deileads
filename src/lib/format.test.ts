import { describe, expect, it } from 'vitest'
import {
  BR_CONFIG,
  formatCEP,
  formatCPF,
  formatDateTimeWith,
  formatDateWith,
  formatListTimestampWith,
  formatMoneyWith,
  formatNumberWith,
  formatPercentWith,
  formatPhoneBR,
  formatRelativeDayWith,
  formatTimeWith,
  parseDecimal,
} from './format'

// Intl usa espaço não separável entre "R$" e o número.
const norm = (s: string) => s.replace(/ | /g, ' ')

describe('padrão Brasil (Velar)', () => {
  it('moeda em real com centavos', () => {
    expect(norm(formatMoneyWith(1490, 'BRL', BR_CONFIG))).toBe('R$ 1.490,00')
    expect(norm(formatMoneyWith(1234567.5, 'BRL', BR_CONFIG))).toBe('R$ 1.234.567,50')
    expect(norm(formatMoneyWith(0, 'BRL', BR_CONFIG))).toBe('R$ 0,00')
  })

  it('data dd/mm/aaaa no fuso de Recife', () => {
    // 03:00 UTC de 05/12 ainda é 04/12 em Recife (UTC-3)
    expect(formatDateWith('2026-12-05T02:30:00Z', BR_CONFIG)).toBe('04/12/2026')
    // data sem hora (previsão de fechamento, vencimento) não pode voltar um dia
    expect(formatDateWith('2026-12-04', BR_CONFIG)).toBe('04/12/2026')
  })

  it('hora em 24 h', () => {
    expect(formatTimeWith('2026-12-04T17:05:00Z', BR_CONFIG)).toBe('14:05')
    expect(formatDateTimeWith('2026-12-04T23:59:00Z', BR_CONFIG)).toBe('04/12/2026 20:59')
  })

  it('hoje, ontem e dia da semana em português', () => {
    const now = new Date('2026-12-04T15:00:00Z') // sexta-feira em Recife
    expect(formatRelativeDayWith('2026-12-04T12:00:00Z', BR_CONFIG, now)).toBe('Hoje')
    expect(formatRelativeDayWith('2026-12-03T12:00:00Z', BR_CONFIG, now)).toBe('Ontem')
    expect(formatRelativeDayWith('2026-11-30T12:00:00Z', BR_CONFIG, now)).toBe('segunda-feira')
    expect(formatRelativeDayWith('2026-11-20T12:00:00Z', BR_CONFIG, now)).toBe('20/11/2026')
    expect(formatListTimestampWith('2026-12-04T12:10:00Z', BR_CONFIG, now)).toBe('09:10')
  })

  it('números com vírgula decimal e ponto de milhar', () => {
    expect(formatNumberWith(1234.5, BR_CONFIG)).toBe('1.234,5')
    expect(norm(formatPercentWith(12.5, BR_CONFIG))).toBe('12,5%')
  })

  it('lê valor digitado com vírgula', () => {
    expect(parseDecimal('1.490,00')).toBe(1490)
    expect(parseDecimal('1490,5')).toBe(1490.5)
    expect(parseDecimal('R$ 1.490')).toBe(1490)
    expect(parseDecimal('1490.50')).toBe(1490.5)
    expect(parseDecimal('1,490.00')).toBe(1490)
    expect(parseDecimal('')).toBeNull()
    expect(parseDecimal('abc')).toBeNull()
  })

  it('telefone com e sem o nono dígito', () => {
    expect(formatPhoneBR('5581999999999')).toBe('+55 (81) 9 9999-9999')
    expect(formatPhoneBR('+55 81 8160-4549')).toBe('+55 (81) 8160-4549')
    expect(formatPhoneBR('81999999999')).toBe('+55 (81) 9 9999-9999')
    expect(formatPhoneBR('14155550123')).toBe('+14155550123')
    expect(formatPhoneBR('')).toBe('')
  })

  it('CPF e CEP com máscara', () => {
    expect(formatCPF('12345678909')).toBe('123.456.789-09')
    expect(formatCEP('55010000')).toBe('55010-000')
    expect(formatCPF('123')).toBe('123')
  })
})
