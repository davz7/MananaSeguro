// D3 — El webhook ya no descarta órdenes que Etherfuse conoce y nosotros no.
//
// Antes, un order_updated de una orden sin fila en Supabase se rechazaba
// como "transición inválida" (null → funded) y el depósito del usuario
// nunca se acreditaba. Ahora se registra a nombre del dueño del customerId,
// y si no se puede identificar se pide a Etherfuse que reintente.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest'
import { crearBaseFalsa } from '../_lib/testing/baseFalsa.js'
import { generaFirma } from '../_lib/webhookHarness.js'

let base

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => base.cliente,
}))

vi.mock('../_lib/soroban.js', () => ({
  ejecutarIntent: vi.fn(async () => ({ hash: 'hash-acreditacion' })),
  IntentError: class IntentError extends Error {},
}))

const SECRETO = 'secreto-webhook-de-prueba'
const ORDEN_ID = 'orden-huerfana-0001'
const CLABE = '646180000000000077'

let handler
let ejecutarIntent
let modoConsulta

beforeAll(async () => {
  ;({ handler } = await import('../etherfuse-webhook.js'))
  ;({ ejecutarIntent } = await import('../_lib/soroban.js'))
})

function webhook(datos) {
  const payload = { type: 'order_updated', data: { orderId: ORDEN_ID, updatedAt: '2026-12-01T00:00:00Z', ...datos } }
  return {
    httpMethod: 'POST',
    headers: { 'x-signature': generaFirma(payload, SECRETO) },
    body: JSON.stringify(payload),
  }
}

function respuesta(status, cuerpo) {
  return { ok: status >= 200 && status < 300, status, text: async () => JSON.stringify(cuerpo) }
}

const orden = () => base.fila('ordenes', 'order_id', ORDEN_ID)

beforeEach(() => {
  vi.stubEnv('WEBHOOK_SECRET', SECRETO)
  vi.stubEnv('WEBHOOK_SECRET_2', '')
  vi.stubEnv('SUPABASE_URL', 'https://proyecto-falso.supabase.co')
  vi.stubEnv('SUPABASE_SERVICE_KEY', 'service-key-falsa')
  vi.stubEnv('ETHERFUSE_API_KEY', 'api-key-falsa')

  base = crearBaseFalsa({
    tablas: {
      usuarios: [{ id: 'usuario-A', customer_id: 'cust-A', lock_years_default: 5 }],
      ordenes: [],
    },
    llavePorTabla: { ordenes: 'order_id' },
  })
  modoConsulta = 'existe'
  vi.stubGlobal('fetch', vi.fn(async () => {
    if (modoConsulta === 'existe') {
      return respuesta(200, { onramp: { depositClabe: CLABE, customerId: 'cust-A', status: 'funded' } })
    }
    if (modoConsulta === 'sinCliente') return respuesta(200, { onramp: { depositClabe: CLABE } })
    return respuesta(503, {})
  }))
  ejecutarIntent.mockClear()
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('webhook — orden desconocida (huérfana)', () => {
  it('funded de una orden sin fila → se registra a nombre del dueño del customerId', async () => {
    const r = await handler(webhook({ status: 'funded', amountInFiat: 500 }))
    expect(r.statusCode).toBe(200)
    expect(orden()).toMatchObject({ usuario_id: 'usuario-A', status: 'funded', deposit_clabe: CLABE, monto_mxn: 500 })
  })

  it('usa el customerId del evento si viene en él', async () => {
    modoConsulta = 'error'
    const r = await handler(webhook({ status: 'funded', customerId: 'cust-A', amountInFiat: 500 }))
    expect(r.statusCode).toBe(200)
    expect(orden()).toMatchObject({ usuario_id: 'usuario-A', status: 'funded' })
  })

  it('completed de una orden sin fila → se registra y se acredita en Stellar', async () => {
    const r = await handler(webhook({ status: 'completed', amountInFiat: 500, amountInTokens: 26 }))
    expect(r.statusCode).toBe(200)
    expect(orden().status).toBe('completed')
    expect(ejecutarIntent).toHaveBeenCalledTimes(1)
  })

  it('sin forma de saber el dueño → 503 para que Etherfuse reintente (no se pierde el evento)', async () => {
    modoConsulta = 'sinCliente'
    const r = await handler(webhook({ status: 'funded' }))
    expect(r.statusCode).toBe(503)
    expect(orden()).toBeUndefined()
  })

  it('customerId sin usuario → 503', async () => {
    const r = await handler(webhook({ status: 'funded', customerId: 'cust-desconocido' }))
    expect(r.statusCode).toBe(503)
  })
})

describe('webhook — orden registrada en creando', () => {
  it('acepta el estado real de Etherfuse y completa la CLABE que faltaba', async () => {
    base.datos.ordenes.push({ order_id: ORDEN_ID, usuario_id: 'usuario-A', status: 'creando', deposit_clabe: null, monto_mxn: 500 })
    const r = await handler(webhook({ status: 'funded' }))
    expect(r.statusCode).toBe(200)
    expect(orden()).toMatchObject({ status: 'funded', deposit_clabe: CLABE })
  })
})
