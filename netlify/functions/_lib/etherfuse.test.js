import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { consultarOrdenEtherfuse, datosDeOrden, EtherfuseError, llamarEtherfuse } from './etherfuse.js'

function respuesta(status, cuerpo) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => (typeof cuerpo === 'string' ? cuerpo : JSON.stringify(cuerpo)),
  }
}

beforeEach(() => {
  vi.stubEnv('ETHERFUSE_API_KEY', 'api-key-de-prueba')
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('llamarEtherfuse — clasificación de fallos', () => {
  it('éxito devuelve el JSON', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => respuesta(200, { quoteId: 'q' })))
    await expect(llamarEtherfuse('/ramp/quote', { method: 'POST', body: {} })).resolves.toEqual({ quoteId: 'q' })
  })

  it('4xx es un rechazo: incierto = false', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => respuesta(400, { message: 'monto inválido' })))
    await expect(llamarEtherfuse('/ramp/order')).rejects.toMatchObject({
      incierto: false, status: 400, message: expect.stringContaining('monto inválido'),
    })
  })

  it.each([500, 502, 503, 408])('%i es incierto: pudo haberse aplicado', async (status) => {
    vi.stubGlobal('fetch', vi.fn(async () => respuesta(status, {})))
    await expect(llamarEtherfuse('/ramp/order')).rejects.toMatchObject({ incierto: true, status })
  })

  it('sin conexión es incierto', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('fetch failed') }))
    await expect(llamarEtherfuse('/ramp/order')).rejects.toMatchObject({ incierto: true, tiempoAgotado: false })
  })

  it('2xx ilegible es incierto', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => respuesta(200, '<html>')))
    await expect(llamarEtherfuse('/ramp/order')).rejects.toMatchObject({ incierto: true })
  })

  it('corta la llamada al agotarse el tiempo y lo marca como tiempo agotado', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('fetch', vi.fn((_url, { signal }) => new Promise((_ok, fallo) => {
      signal.addEventListener('abort', () => {
        const e = new Error('aborted'); e.name = 'AbortError'; fallo(e)
      })
    })))
    const promesa = llamarEtherfuse('/ramp/order', { timeoutMs: 1_000 })
    const esperado = expect(promesa).rejects.toMatchObject({ incierto: true, tiempoAgotado: true })
    await vi.advanceTimersByTimeAsync(1_000)
    await esperado
  })

  it('sin API key no llama y es un rechazo seguro', async () => {
    vi.stubEnv('ETHERFUSE_API_KEY', '')
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    await expect(llamarEtherfuse('/ramp/order')).rejects.toBeInstanceOf(EtherfuseError)
    expect(fetch).not.toHaveBeenCalled()
  })
})

describe('consultarOrdenEtherfuse', () => {
  it('404 → null (Etherfuse confirma que no existe)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => respuesta(404, {})))
    await expect(consultarOrdenEtherfuse('o-1')).resolves.toBeNull()
  })

  it('5xx → lanza (no se puede saber)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => respuesta(503, {})))
    await expect(consultarOrdenEtherfuse('o-1')).rejects.toMatchObject({ incierto: true })
  })

  it('normaliza la forma anidada en onramp', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => respuesta(200, { onramp: { depositClabe: '123', status: 'funded', customerId: 'c' } })))
    await expect(consultarOrdenEtherfuse('o-1')).resolves.toMatchObject({ depositClabe: '123', status: 'funded', customerId: 'c' })
  })
})

describe('datosDeOrden', () => {
  it('acepta la forma plana', () => {
    expect(datosDeOrden({ deposit_clabe: '9', customer_id: 'c' })).toMatchObject({ depositClabe: '9', customerId: 'c' })
  })
})
