import { afterEach, describe, expect, it, vi } from 'vitest'
import { postWebhookComNovaTentativa } from './engine'

// Sem esperar de verdade: as pausas entre tentativas são injetadas.
const semEspera = { dormir: async () => {}, esperas: [3_000, 15_000] }
const resposta = (status: number) => new Response('', { status })

afterEach(() => vi.unstubAllGlobals())

describe('postWebhookComNovaTentativa', () => {
  it('passa de primeira sem repetir', async () => {
    const f = vi.fn().mockResolvedValue(resposta(200))
    vi.stubGlobal('fetch', f)
    await expect(postWebhookComNovaTentativa('https://x.test/h', { method: 'POST' }, semEspera)).resolves.toEqual({ status: 200, tentativas: 1 })
    expect(f).toHaveBeenCalledTimes(1)
  })

  it('504 e depois 200: tenta de novo e passa (o caso do teste de 29/11)', async () => {
    const f = vi.fn().mockResolvedValueOnce(resposta(504)).mockResolvedValueOnce(resposta(200))
    vi.stubGlobal('fetch', f)
    const dormidas: number[] = []
    const r = await postWebhookComNovaTentativa('https://x.test/h', { method: 'POST' }, { esperas: [3_000, 15_000], dormir: async (ms) => { dormidas.push(ms) } })
    expect(r).toEqual({ status: 200, tentativas: 2 })
    expect(dormidas).toEqual([3_000])
  })

  it('erro de rede também tenta de novo', async () => {
    const f = vi.fn().mockRejectedValueOnce(new TypeError('fetch failed')).mockResolvedValueOnce(resposta(200))
    vi.stubGlobal('fetch', f)
    await expect(postWebhookComNovaTentativa('https://x.test/h', { method: 'POST' }, semEspera)).resolves.toEqual({ status: 200, tentativas: 2 })
  })

  it('falha passageira 3 vezes: desiste com a mensagem do último erro', async () => {
    const f = vi.fn().mockResolvedValue(resposta(503))
    vi.stubGlobal('fetch', f)
    await expect(postWebhookComNovaTentativa('https://x.test/h', { method: 'POST' }, semEspera)).rejects.toThrow('webhook returned 503 (depois de 3 tentativas)')
    expect(f).toHaveBeenCalledTimes(3)
  })

  it('erro do pedido (404) não repete', async () => {
    const f = vi.fn().mockResolvedValue(resposta(404))
    vi.stubGlobal('fetch', f)
    await expect(postWebhookComNovaTentativa('https://x.test/h', { method: 'POST' }, semEspera)).rejects.toThrow('webhook returned 404')
    expect(f).toHaveBeenCalledTimes(1)
  })

  it('429 (limite) repete', async () => {
    const f = vi.fn().mockResolvedValueOnce(resposta(429)).mockResolvedValueOnce(resposta(201))
    vi.stubGlobal('fetch', f)
    await expect(postWebhookComNovaTentativa('https://x.test/h', { method: 'POST' }, semEspera)).resolves.toEqual({ status: 201, tentativas: 2 })
  })
})
