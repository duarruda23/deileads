import { describe, expect, it } from 'vitest'

import {
  bearerToken,
  countBodyVariables,
  hashTemplateSendKey,
  parseTemplateSendKeys,
  resolveTemplateSendKey,
  validateTemplateSendBody,
} from './template-send'

const ACCOUNT = '62bc9516-c38f-4926-8962-33762f6a8e40'
const KEY = 'chave-de-teste-nao-usada-em-producao'
const env = (extra: Record<string, unknown> = {}) =>
  JSON.stringify({
    [hashTemplateSendKey(KEY)]: { account_id: ACCOUNT, templates: ['acesso_liberado_hotmart'] },
    ...extra,
  })

describe('parseTemplateSendKeys', () => {
  it('reads a valid entry', () => {
    expect(parseTemplateSendKeys(env())).toEqual([
      { hash: hashTemplateSendKey(KEY), accountId: ACCOUNT, templates: ['acesso_liberado_hotmart'] },
    ])
  })

  it('returns nothing when the env is missing or not JSON', () => {
    expect(parseTemplateSendKeys(undefined)).toEqual([])
    expect(parseTemplateSendKeys('  ')).toEqual([])
    expect(parseTemplateSendKeys('{nope')).toEqual([])
    expect(parseTemplateSendKeys('[]')).toEqual([])
  })

  it('drops malformed entries instead of throwing', () => {
    const keys = parseTemplateSendKeys(
      env({
        'plaintext-key-by-mistake': { account_id: ACCOUNT, templates: ['x'] },
        ['a'.repeat(64)]: { account_id: 'not-a-uuid', templates: ['x'] },
        ['b'.repeat(64)]: { account_id: ACCOUNT, templates: [] },
        ['c'.repeat(64)]: { account_id: ACCOUNT, templates: ['Nome Inválido'] },
      }),
    )
    expect(keys).toHaveLength(1)
  })
})

describe('resolveTemplateSendKey', () => {
  const keys = parseTemplateSendKeys(env())

  it('matches the right plaintext key', () => {
    expect(resolveTemplateSendKey(KEY, keys)?.accountId).toBe(ACCOUNT)
  })

  it('rejects a wrong, empty or hashed key', () => {
    expect(resolveTemplateSendKey('outra', keys)).toBeNull()
    expect(resolveTemplateSendKey('', keys)).toBeNull()
    expect(resolveTemplateSendKey(null, keys)).toBeNull()
    // Presenting the stored hash itself must not authenticate.
    expect(resolveTemplateSendKey(hashTemplateSendKey(KEY), keys)).toBeNull()
  })

  it('rejects everything when nothing is configured', () => {
    expect(resolveTemplateSendKey(KEY, [])).toBeNull()
  })
})

describe('bearerToken', () => {
  it('extracts the token', () => {
    expect(bearerToken('Bearer abc')).toBe('abc')
    expect(bearerToken('bearer   abc ')).toBe('abc')
  })
  it('returns null otherwise', () => {
    expect(bearerToken(null)).toBeNull()
    expect(bearerToken('Basic abc')).toBeNull()
    expect(bearerToken('Bearer ')).toBeNull()
  })
})

describe('validateTemplateSendBody', () => {
  const base = {
    phone: '+55 (32) 98765-4321',
    name: 'Maria  Silva',
    email: ' Cliente@Exemplo.com ',
    template: 'acesso_liberado_hotmart',
    params: ['Maria', 'cliente@exemplo.com'],
  }

  it('normalizes a valid body', () => {
    expect(validateTemplateSendBody(base)).toEqual({
      ok: true,
      value: {
        phone: '5532987654321',
        name: 'Maria Silva',
        email: 'cliente@exemplo.com',
        template: 'acesso_liberado_hotmart',
        language: 'pt_BR',
        params: ['Maria', 'cliente@exemplo.com'],
      },
    })
  })

  it('collapses whitespace inside params (Meta rejects line breaks)', () => {
    const r = validateTemplateSendBody({ ...base, params: ['Ma\nria', ' a   b '] })
    expect(r.ok && r.value.params).toEqual(['Ma ria', 'a b'])
  })

  it('accepts a body without params, name or email', () => {
    const r = validateTemplateSendBody({ phone: '5532987654321', template: 'aviso' })
    expect(r.ok && r.value).toMatchObject({ params: [], name: null, email: null })
  })

  it.each([
    ['not an object', null],
    ['array', []],
    ['missing template', { ...base, template: undefined }],
    ['bad template name', { ...base, template: 'Acesso Liberado' }],
    ['bad language', { ...base, language: 'portugues' }],
    ['missing phone', { ...base, phone: undefined }],
    ['phone too short', { ...base, phone: '987654321' }],
    ['phone with letters only', { ...base, phone: 'abc' }],
    ['params not an array', { ...base, params: 'Maria' }],
    ['non-string param', { ...base, params: ['Maria', 3] }],
    ['empty param', { ...base, params: ['Maria', '   '] }],
    ['too many params', { ...base, params: Array(11).fill('x') }],
    ['param too long', { ...base, params: ['x'.repeat(201)] }],
  ])('rejects %s', (_label, body) => {
    expect(validateTemplateSendBody(body).ok).toBe(false)
  })
})

describe('countBodyVariables', () => {
  it('counts distinct variables', () => {
    expect(countBodyVariables('Oi, {{1}}! Enviamos para {{2}}. Tchau, {{1}}.')).toBe(2)
    expect(countBodyVariables('Sem variável')).toBe(0)
  })
})
