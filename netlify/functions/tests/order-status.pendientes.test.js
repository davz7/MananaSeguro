// D3 — El listado de órdenes resuelve las que quedaron en `creando` y no
// muestra las que nunca existieron en Etherfuse. También cubre el barrido
// programado (reconciliar-ordenes), que usa la misma resolución.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { issueSession } from '../_lib/session.js'
import { claveDePrueba } from '../_lib/testing/claves.js'
import { crearBaseFalsa } from '../_lib/testing/baseFalsa.js'

let base

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => base.cliente,
}))

const { handler } = await import('../order-status.js')
const { handler: reconciliar } = await import('../reconciliar-ordenes.js')

const VIEJO = new Date(Date.now() - 5 * 60_000).toISOString()
const CLABE = '646180000000000055'

function respuesta(status, cuerpo) {
  return { ok: status >= 200 && status < 300, status, text: async () => JSON.stringify(cuerpo) }
}

async function listar(query) {
  const { token } = await issueSession('usuario-A')
  const res = await handler({
    httpMethod: 'GET',
    headers: { authorization: `Bearer ${token}` },
    queryStringParameters: query,
  })
  return { status: res.statusCode, cuerpo: JSON.parse(res.body) }
}

function fila(datos) {
  return { usuario_id: 'usuario-A', monto_mxn: 500, deposit_clabe: null, created_at: VIEJO, updated_at: VIEJO, ...datos }
}

let existentes

beforeEach(() => {
  vi.stubEnv('SESSION_SIGNING_KEY', claveDePrueba())
  vi.stubEnv('SUPABASE_URL', 'https://proyecto.supabase.co')
  vi.stubEnv('SUPABASE_SERVICE_KEY', 'service-role')
  vi.stubEnv('ETHERFUSE_API_KEY', 'api-key-de-prueba')
  existentes = new Set()
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    const id = decodeURIComponent(new URL(url).pathname.split('/').pop())
    return existentes.has(id)
      ? respuesta(200, { onramp: { depositClabe: CLABE, status: 'created' } })
      : respuesta(404, {})
  }))
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('order-status — órdenes pendientes', () => {
  it('consulta por orderId: una orden en creando que existe en Etherfuse sale con su CLABE', async () => {
    base = crearBaseFalsa({ tablas: { ordenes: [fila({ order_id: 'o-1', status: 'creando' })] } })
    existentes.add('o-1')
    const r = await listar({ orderId: 'o-1' })
    expect(r.cuerpo).toMatchObject({ status: 'created', depositClabe: CLABE })
    expect(base.fila('ordenes', 'order_id', 'o-1').status).toBe('created')
  })

  it('listado: no muestra fallidas sin CLABE (nunca existieron en Etherfuse)', async () => {
    base = crearBaseFalsa({
      tablas: {
        ordenes: [
          fila({ order_id: 'o-ok', status: 'created', deposit_clabe: CLABE }),
          fila({ order_id: 'o-nunca', status: 'failed' }),
          fila({ order_id: 'o-fallida-real', status: 'failed', deposit_clabe: CLABE }),
        ],
      },
    })
    const r = await listar()
    const ids = r.cuerpo.ordenes.map((o) => o.order_id)
    expect(ids).toEqual(['o-ok', 'o-fallida-real'])
  })

  it('listado: una creando que Etherfuse no tiene se descarta y desaparece del listado', async () => {
    base = crearBaseFalsa({ tablas: { ordenes: [fila({ order_id: 'o-x', status: 'creando' })] } })
    const r = await listar()
    expect(r.cuerpo.ordenes).toEqual([])
    expect(base.fila('ordenes', 'order_id', 'o-x').status).toBe('failed')
  })
})

describe('reconciliar-ordenes — barrido programado', () => {
  it('resuelve las órdenes en creando: recupera las que existen y descarta las demás', async () => {
    base = crearBaseFalsa({
      tablas: {
        ordenes: [
          fila({ order_id: 'o-existe', status: 'creando' }),
        ],
      },
    })
    existentes.add('o-existe')
    const r = await reconciliar()
    expect(JSON.parse(r.body)).toMatchObject({ ok: true, revisadas: 1, resueltas: 1 })
    expect(base.fila('ordenes', 'order_id', 'o-existe')).toMatchObject({ status: 'created', deposit_clabe: CLABE })
  })

  it('no toca órdenes recientes (su petición puede seguir viva)', async () => {
    const ahora = new Date().toISOString()
    base = crearBaseFalsa({ tablas: { ordenes: [fila({ order_id: 'o-nueva', status: 'creando', created_at: ahora, updated_at: ahora })] } })
    const r = await reconciliar()
    expect(JSON.parse(r.body).revisadas).toBe(0)
    expect(fetch).not.toHaveBeenCalled()
  })
})
