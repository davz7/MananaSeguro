import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ApiError,
  SESION_EXPIRADA_EVENT,
  apiJson,
  guardarSesion,
  leerSesion,
  normalizarError,
  sesionVigente,
  TIMEOUT_DEFAULT_MS,
} from './api'

function respuesta(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => (body === undefined ? '' : typeof body === 'string' ? body : JSON.stringify(body)),
  }
}

const futuro = () => new Date(Date.now() + 60_000).toISOString()
const pasado = () => new Date(Date.now() - 60_000).toISOString()

describe('normalizarError', () => {
  it('errorBody → { error, requestId }', () => {
    const e = normalizarError(404, { error: 'Orden no encontrada', requestId: 'r1' })
    expect(e).toBeInstanceOf(ApiError)
    expect(e).toMatchObject({ status: 404, code: 'NOT_FOUND', message: 'Orden no encontrada', requestId: 'r1' })
  })

  it('sign-intent → { ok:false, code, message }', () => {
    const e = normalizarError(409, { ok: false, code: 'LOCK_ACTIVE', message: 'Bloqueado' })
    expect(e).toMatchObject({ status: 409, code: 'LOCK_ACTIVE', message: 'Bloqueado' })
  })

  it('403 de deposit prefiere `mensaje` y conserva los datos extra', () => {
    const e = normalizarError(403, { error: 'KYC pendiente', mensaje: 'Completa tu KYC', kycStatus: 'pending' })
    expect(e.message).toBe('Completa tu KYC')
    expect(e.code).toBe('FORBIDDEN')
    expect(e.data.kycStatus).toBe('pending')
  })

  it('sin cuerpo usa el status', () => {
    const e = normalizarError(502, null)
    expect(e).toMatchObject({ code: 'INTERNAL', message: 'HTTP 502', requestId: null })
  })
})

describe('sesión', () => {
  beforeEach(() => localStorage.clear())

  it('sesionVigente respeta expiresAt', () => {
    expect(sesionVigente()).toBe(false)
    guardarSesion({ token: 't', expiresAt: futuro() })
    expect(sesionVigente()).toBe(true)
    guardarSesion({ token: 't', expiresAt: pasado() })
    expect(sesionVigente()).toBe(false)
  })

  it('no guarda sesiones sin token', () => {
    guardarSesion({ expiresAt: futuro() })
    expect(leerSesion()).toBeNull()
  })
})

describe('apiJson', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.stubGlobal('fetch', vi.fn())
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('manda el token y serializa el body', async () => {
    guardarSesion({ token: 'abc', expiresAt: futuro() })
    fetch.mockResolvedValue(respuesta(200, { ok: true }))

    const data = await apiJson('/api/x', { method: 'POST', body: { a: 1 } })

    expect(data).toEqual({ ok: true })
    const [url, init] = fetch.mock.calls[0]
    expect(url).toBe('/api/x')
    expect(init.headers.get('Authorization')).toBe('Bearer abc')
    expect(init.headers.get('Content-Type')).toBe('application/json')
    expect(init.body).toBe('{"a":1}')
  })

  it('no manda un token vencido', async () => {
    guardarSesion({ token: 'viejo', expiresAt: pasado() })
    fetch.mockResolvedValue(respuesta(200, {}))
    await apiJson('/api/x')
    expect(fetch.mock.calls[0][1].headers.has('Authorization')).toBe(false)
  })

  it('auth=false no manda token', async () => {
    guardarSesion({ token: 'abc', expiresAt: futuro() })
    fetch.mockResolvedValue(respuesta(200, {}))
    await apiJson('/api/auth/google', { method: 'POST', body: {}, auth: false })
    expect(fetch.mock.calls[0][1].headers.has('Authorization')).toBe(false)
  })

  it('401 limpia la sesión y avisa a la app', async () => {
    guardarSesion({ token: 'abc', expiresAt: futuro() })
    fetch.mockResolvedValue(respuesta(401, { ok: false, code: 'UNAUTHENTICATED', message: 'Sesión inválida' }))
    const listener = vi.fn()
    window.addEventListener(SESION_EXPIRADA_EVENT, listener)

    await expect(apiJson('/api/metas')).rejects.toMatchObject({ status: 401, code: 'UNAUTHENTICATED' })
    expect(listener).toHaveBeenCalledTimes(1)
    expect(leerSesion()).toBeNull()

    window.removeEventListener(SESION_EXPIRADA_EVENT, listener)
  })

  it('error de red → ApiError NETWORK_OFFLINE (petición enviada: resultado incierto)', async () => {
    fetch.mockRejectedValue(new TypeError('Failed to fetch'))
    await expect(apiJson('/api/x')).rejects.toMatchObject({ status: 0, code: 'NETWORK_OFFLINE', enviada: true })
  })

  it('cuerpo no JSON en error → error de sistema (el texto crudo no se usa como mensaje)', async () => {
    fetch.mockResolvedValue(respuesta(500, 'Internal Server Error'))
    await expect(apiJson('/api/x')).rejects.toMatchObject({ status: 500, message: 'HTTP 500', esDeSistema: true })
  })

  it('404 sin mensaje (endpoint inexistente) → error de sistema', async () => {
    fetch.mockResolvedValue(respuesta(404, '<!doctype html><title>Not found</title>'))
    await expect(apiJson('/api/no-existe')).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND', esDeSistema: true })
  })

  it('404 con mensaje del backend → error de negocio', async () => {
    fetch.mockResolvedValue(respuesta(404, { error: 'Orden no encontrada', requestId: 'r9' }))
    await expect(apiJson('/api/etherfuse/order-status?orderId=x'))
      .rejects.toMatchObject({ status: 404, message: 'Orden no encontrada', esDeSistema: false })
  })

  it('escribe en consola el tipo de error con método, url y status', async () => {
    fetch.mockResolvedValue(respuesta(404, ''))
    await expect(apiJson('/api/metas', { method: 'PATCH', body: {} })).rejects.toBeInstanceOf(ApiError)
    expect(console.error).toHaveBeenCalledWith(
      expect.stringContaining('[API] PATCH /api/metas → HTTP 404 · NOT_FOUND · error de sistema'),
      expect.any(Object),
    )
  })
})

// ── D3: fallas de red con estado definido ───────────────────────────────

// fetch que nunca responde hasta que lo cancelan (como una red colgada).
function fetchColgado() {
  return vi.fn((_url, { signal }) => new Promise((_ok, fallo) => {
    signal.addEventListener('abort', () => {
      const e = new Error('The operation was aborted.')
      e.name = 'AbortError'
      fallo(e)
    })
  }))
}

describe('apiJson — tiempo límite, sin conexión y cancelación', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('una petición colgada termina en NETWORK_TIMEOUT al cumplirse el tiempo límite', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('fetch', fetchColgado())
    const promesa = apiJson('/api/x', { timeoutMs: 5_000 })
    const esperado = expect(promesa).rejects.toMatchObject({ code: 'NETWORK_TIMEOUT', status: 0 })
    await vi.advanceTimersByTimeAsync(5_000)
    await esperado
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('NETWORK_TIMEOUT'), expect.any(Object))
  })

  it('el tiempo límite por defecto es TIMEOUT_DEFAULT_MS', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('fetch', fetchColgado())
    const promesa = apiJson('/api/x')
    let resuelta = false
    promesa.catch(() => { resuelta = true })
    await vi.advanceTimersByTimeAsync(TIMEOUT_DEFAULT_MS - 1)
    expect(resuelta).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    await expect(promesa).rejects.toMatchObject({ code: 'NETWORK_TIMEOUT' })
  })

  it('el tiempo límite también cubre la lectura del cuerpo', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('fetch', vi.fn(async (_url, { signal }) => ({
      ok: true,
      status: 200,
      text: () => new Promise((_ok, fallo) => signal.addEventListener('abort', () => fallo(new Error('aborted')))),
    })))
    const promesa = apiJson('/api/x', { timeoutMs: 1_000 })
    const esperado = expect(promesa).rejects.toMatchObject({ code: 'NETWORK_TIMEOUT', status: 200 })
    await vi.advanceTimersByTimeAsync(1_000)
    await esperado
  })

  it('si se corta la conexión leyendo el cuerpo sale ApiError, no un TypeError crudo', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      status: 200,
      text: async () => { throw new TypeError('network error') },
    })))
    const err = await apiJson('/api/x').catch((e) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect(err).toMatchObject({ code: 'NETWORK_OFFLINE', status: 200 })
  })

  it('con el navegador offline no intenta la petición (enviada = false)', async () => {
    const fetchEspia = vi.fn()
    vi.stubGlobal('fetch', fetchEspia)
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    await expect(apiJson('/api/x', { method: 'POST', body: {} }))
      .rejects.toMatchObject({ code: 'NETWORK_OFFLINE', enviada: false })
    expect(fetchEspia).not.toHaveBeenCalled()
  })

  it('cancelada por quien llama → ABORTED, sin registrar en consola', async () => {
    vi.stubGlobal('fetch', fetchColgado())
    const controlador = new AbortController()
    const promesa = apiJson('/api/x', { signal: controlador.signal })
    controlador.abort()
    await expect(promesa).rejects.toMatchObject({ code: 'ABORTED' })
    expect(console.error).not.toHaveBeenCalled()
  })

  it('limpia el temporizador cuando la petición termina bien', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('fetch', vi.fn(async () => respuesta(200, { ok: true })))
    await apiJson('/api/x')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('504 del gateway sin código propio conserva el status para clasificarlo', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => respuesta(504, '<html>Gateway Timeout</html>')))
    await expect(apiJson('/api/x')).rejects.toMatchObject({ status: 504, esDeSistema: true })
  })
})
