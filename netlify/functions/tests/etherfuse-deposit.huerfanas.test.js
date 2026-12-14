// D3 — Fallas de red sin órdenes huérfanas en la creación de depósitos.
//
// Cada caso simula una falla entre nuestro backend y Etherfuse y afirma dos
// cosas: qué recibe el cliente y qué queda en la tabla `ordenes`. La regla
// que se comprueba: toda orden que Etherfuse PUDO crear tiene su fila aquí,
// y reintentar con la misma clave nunca crea una segunda orden.
//
// Etherfuse y Supabase están simulados; ids y llaves son inventados.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { issueSession } from '../_lib/session.js'
import { claveDePrueba } from '../_lib/testing/claves.js'
import { crearBaseFalsa } from '../_lib/testing/baseFalsa.js'

let base

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => base.cliente,
}))

const { handler } = await import('../etherfuse-deposit.js')

const CLAVE = '11111111-2222-4333-8444-555555555555'
const CLABE = '646180000000000001'
const CLABE_RECUPERADA = '646180000000000099'
const HACE_UN_MINUTO = () => new Date(Date.now() - 61_000).toISOString()
const HACE_DOS_MINUTOS = () => new Date(Date.now() - 120_000).toISOString()

const USUARIO = {
  id: 'usuario-A',
  customer_id: 'cust-A',
  bank_account_id: 'bank-A',
  stellar_public_key: 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAB',
  kyc_status: 'approved',
  bank_account_status: 'active',
}

// ── Etherfuse simulado ───────────────────────────────────────────────────
// Cada ruta responde según el modo configurado en la prueba.
let modo
let llamadasEtherfuse

function respuesta(status, cuerpo) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => (typeof cuerpo === 'string' ? cuerpo : JSON.stringify(cuerpo)),
  }
}

function abortado() {
  const err = new Error('This operation was aborted')
  err.name = 'AbortError'
  return err
}

async function etherfuseSimulado(url, opciones) {
  const ruta = new URL(url).pathname
  llamadasEtherfuse.push({ ruta, metodo: opciones?.method, body: opciones?.body && JSON.parse(opciones.body) })

  if (ruta === '/ramp/quote') {
    if (modo.quote === 'timeout') throw abortado()
    if (modo.quote === '500') return respuesta(500, { message: 'caído' })
    return respuesta(200, { quoteId: 'quote-1', targetAmount: '26', feeAmount: '5' })
  }
  if (ruta === '/ramp/order') {
    if (modo.order === 'timeout') throw abortado()
    if (modo.order === 'red') throw new TypeError('fetch failed')
    if (modo.order === '500') return respuesta(500, { message: 'caído' })
    if (modo.order === '400') return respuesta(400, { message: 'cuenta bancaria inválida' })
    if (modo.order === 'sinClabe') return respuesta(200, { onramp: {} })
    if (modo.order === 'ilegible') return respuesta(200, '<html>')
    return respuesta(200, { onramp: { depositClabe: CLABE, depositBankName: 'STP' } })
  }
  if (ruta.startsWith('/ramp/order/')) {
    if (modo.consulta === 'existe') {
      return respuesta(200, { onramp: { depositClabe: CLABE_RECUPERADA, status: 'created' } })
    }
    if (modo.consulta === 'error') return respuesta(503, { message: 'no disponible' })
    return respuesta(404, { message: 'not found' })
  }
  throw new Error(`Ruta no simulada: ${ruta}`)
}

const rutas = () => llamadasEtherfuse.map((c) => c.ruta)

// ── Petición ─────────────────────────────────────────────────────────────
async function depositar({ usuarioId = 'usuario-A', montoMxn = 500, idempotencyKey = CLAVE } = {}) {
  const { token } = await issueSession(usuarioId)
  const res = await handler({
    httpMethod: 'POST',
    headers: { authorization: `Bearer ${token}` },
    body: JSON.stringify({ montoMxn, idempotencyKey }),
  })
  return { status: res.statusCode, cuerpo: JSON.parse(res.body) }
}

const orden = () => base.fila('ordenes', 'order_id', CLAVE)

function sembrarOrden(fila) {
  base.datos.ordenes.push({
    order_id: CLAVE,
    usuario_id: 'usuario-A',
    monto_mxn: 500,
    deposit_clabe: null,
    created_at: HACE_DOS_MINUTOS(),
    updated_at: HACE_DOS_MINUTOS(),
    ...fila,
  })
}

beforeEach(() => {
  vi.stubEnv('SESSION_SIGNING_KEY', claveDePrueba())
  vi.stubEnv('SUPABASE_URL', 'https://proyecto.supabase.co')
  vi.stubEnv('SUPABASE_SERVICE_KEY', 'service-role')
  vi.stubEnv('ETHERFUSE_API_KEY', 'api-key-de-prueba')
  vi.stubEnv('ETHERFUSE_ENV', 'sandbox')

  base = crearBaseFalsa({
    tablas: { usuarios: [USUARIO], ordenes: [] },
    llavePorTabla: { ordenes: 'order_id' },
  })
  modo = {}
  llamadasEtherfuse = []
  vi.stubGlobal('fetch', vi.fn(etherfuseSimulado))
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

// ─────────────────────────────────────────────────────────────────────────

describe('depósito — camino feliz', () => {
  it('usa la clave del cliente como orderId y guarda la CLABE', async () => {
    const r = await depositar()
    expect(r.status).toBe(200)
    expect(r.cuerpo).toMatchObject({ orderId: CLAVE, depositClabe: CLABE, status: 'created' })
    expect(orden()).toMatchObject({ status: 'created', deposit_clabe: CLABE, usuario_id: 'usuario-A' })
  })

  it('registra la fila ANTES de pedir la orden a Etherfuse', async () => {
    let estadoAlPedirOrden
    vi.stubGlobal('fetch', vi.fn(async (url, opciones) => {
      if (new URL(url).pathname === '/ramp/order') estadoAlPedirOrden = orden()?.status
      return etherfuseSimulado(url, opciones)
    }))
    await depositar()
    expect(estadoAlPedirOrden).toBe('creando')
  })

  it('manda a Etherfuse el mismo orderId que guarda', async () => {
    await depositar()
    const pedida = llamadasEtherfuse.find((c) => c.ruta === '/ramp/order')
    expect(pedida.body.orderId).toBe(CLAVE)
  })
})

describe('depósito — fallas antes de que exista la orden', () => {
  it('si no se puede registrar la fila, no llama a Etherfuse (nada que pueda quedar huérfano)', async () => {
    base.fallos['ordenes.insert'] = { message: 'connection refused' }
    const r = await depositar()
    expect(r.status).toBe(500)
    expect(llamadasEtherfuse).toHaveLength(0)
  })

  it('cotización con tiempo agotado → 504 PROVEEDOR_TIMEOUT y no se pide la orden', async () => {
    modo.quote = 'timeout'
    const r = await depositar()
    expect(r.status).toBe(504)
    expect(r.cuerpo.code).toBe('PROVEEDOR_TIMEOUT')
    expect(rutas()).not.toContain('/ramp/order')
    expect(orden()).toMatchObject({ status: 'failed', deposit_clabe: null })
  })

  it('cotización con error del servidor → 502 PROVEEDOR_ERROR', async () => {
    modo.quote = '500'
    const r = await depositar()
    expect(r.status).toBe(502)
    expect(r.cuerpo.code).toBe('PROVEEDOR_ERROR')
    expect(orden().status).toBe('failed')
  })

  it('Etherfuse rechaza la orden (4xx) → 502 y la fila queda fallida, sin CLABE', async () => {
    modo.order = '400'
    const r = await depositar()
    expect(r.status).toBe(502)
    expect(orden()).toMatchObject({ status: 'failed', deposit_clabe: null })
  })
})

describe('depósito — resultado incierto: la orden PUDO crearse en Etherfuse', () => {
  it.each([
    ['tiempo agotado', 'timeout'],
    ['sin conexión', 'red'],
    ['error del servidor (5xx)', '500'],
    ['respuesta sin CLABE', 'sinClabe'],
    ['respuesta ilegible', 'ilegible'],
  ])('%s → 409 ORDEN_PENDIENTE y la fila sigue registrada en creando', async (_nombre, falla) => {
    modo.order = falla
    const r = await depositar()
    expect(r.status).toBe(409)
    expect(r.cuerpo.code).toBe('ORDEN_PENDIENTE')
    expect(orden()).toMatchObject({ status: 'creando', usuario_id: 'usuario-A', monto_mxn: 500 })
  })

  it('si falla la confirmación final en Supabase, responde la CLABE y la fila queda en creando (no huérfana)', async () => {
    let updates = 0
    const original = base.cliente.from
    base.cliente.from = (tabla) => {
      const consulta = original(tabla)
      const update = consulta.update
      consulta.update = (cambios) => {
        if (tabla === 'ordenes' && cambios.status === 'created' && updates++ === 0) {
          base.fallos['ordenes.update'] = { message: 'timeout' }
        }
        return update(cambios)
      }
      return consulta
    }
    const r = await depositar()
    expect(r.status).toBe(200)
    expect(r.cuerpo.depositClabe).toBe(CLABE)
    expect(orden().status).toBe('creando')
  })
})

describe('depósito — reintento con la misma clave', () => {
  it('después de un éxito devuelve la MISMA CLABE sin crear otra orden', async () => {
    await depositar()
    llamadasEtherfuse = []
    const r = await depositar()
    expect(r.status).toBe(200)
    expect(r.cuerpo).toMatchObject({ depositClabe: CLABE, replayed: true })
    expect(llamadasEtherfuse).toHaveLength(0)
    expect(base.datos.ordenes).toHaveLength(1)
  })

  it('orden en creando que SÍ existe en Etherfuse → recupera su CLABE, sin crear otra', async () => {
    sembrarOrden({ status: 'creando' })
    modo.consulta = 'existe'
    const r = await depositar()
    expect(r.status).toBe(200)
    expect(r.cuerpo).toMatchObject({ depositClabe: CLABE_RECUPERADA, replayed: true })
    expect(rutas()).toEqual([`/ramp/order/${CLAVE}`])
    expect(orden()).toMatchObject({ status: 'created', deposit_clabe: CLABE_RECUPERADA })
  })

  it('orden en creando que Etherfuse NO creó → se crea con el mismo orderId (una sola fila)', async () => {
    sembrarOrden({ status: 'creando' })
    modo.consulta = '404'
    const r = await depositar()
    expect(r.status).toBe(200)
    expect(rutas()).toEqual([`/ramp/order/${CLAVE}`, '/ramp/quote', '/ramp/order'])
    expect(base.datos.ordenes).toHaveLength(1)
    expect(orden()).toMatchObject({ status: 'created', deposit_clabe: CLABE })
  })

  it('orden en creando sin poder consultar Etherfuse → sigue pendiente, no se crea otra', async () => {
    sembrarOrden({ status: 'creando' })
    modo.consulta = 'error'
    const r = await depositar()
    expect(r.status).toBe(409)
    expect(r.cuerpo.code).toBe('ORDEN_PENDIENTE')
    expect(rutas()).not.toContain('/ramp/order')
  })

  it('orden en creando reciente (la petición original puede seguir viva) → pendiente sin consultar', async () => {
    const ahora = new Date().toISOString()
    sembrarOrden({ status: 'creando', created_at: ahora, updated_at: ahora })
    const r = await depositar()
    expect(r.cuerpo.code).toBe('ORDEN_PENDIENTE')
    expect(llamadasEtherfuse).toHaveLength(0)
  })

  it('tras un rechazo sin orden, reintenta con el mismo orderId', async () => {
    sembrarOrden({ status: 'failed', updated_at: HACE_UN_MINUTO() })
    const r = await depositar()
    expect(r.status).toBe(200)
    expect(orden()).toMatchObject({ status: 'created', deposit_clabe: CLABE })
  })

  it('una orden que existió y ya no está activa no se reabre', async () => {
    sembrarOrden({ status: 'cancelled', deposit_clabe: CLABE })
    const r = await depositar()
    expect(r.status).toBe(409)
    expect(r.cuerpo.code).toBe('ORDEN_CERRADA')
    expect(llamadasEtherfuse).toHaveLength(0)
  })

  it('la misma clave con otro monto se rechaza', async () => {
    sembrarOrden({ status: 'created', deposit_clabe: CLABE })
    const r = await depositar({ montoMxn: 900 })
    expect(r.status).toBe(409)
    expect(r.cuerpo.code).toBe('IDEMPOTENCIA_CONFLICTO')
  })

  it('la clave de otro usuario se rechaza sin revelar su orden', async () => {
    sembrarOrden({ status: 'created', deposit_clabe: CLABE, usuario_id: 'usuario-B' })
    const r = await depositar()
    expect(r.status).toBe(409)
    expect(JSON.stringify(r.cuerpo)).not.toContain(CLABE)
  })

  it('una clave que no es UUID se rechaza con 400', async () => {
    const r = await depositar({ idempotencyKey: 'no-es-uuid' })
    expect(r.status).toBe(400)
    expect(llamadasEtherfuse).toHaveLength(0)
  })
})
