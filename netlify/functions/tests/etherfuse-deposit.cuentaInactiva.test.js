// SEC-04: una cuenta dada de baja o con su llave destruida no puede crear
// órdenes de depósito, aunque su token siga siendo válido (dura 24 h).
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
const FECHA = '2026-12-01T00:00:00Z'

const ACTIVO = {
  id: 'usuario-A',
  customer_id: 'cust-A',
  bank_account_id: 'bank-A',
  stellar_public_key: 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAB',
  kyc_status: 'approved',
  bank_account_status: 'active',
  deleted_at: null,
  key_destroyed_at: null,
}

function respuesta(cuerpo) {
  return { ok: true, status: 200, text: async () => JSON.stringify(cuerpo) }
}

async function depositarComo(cambios) {
  base = crearBaseFalsa({
    tablas: { usuarios: [{ ...ACTIVO, ...cambios }], ordenes: [] },
    llavePorTabla: { ordenes: 'order_id' },
  })
  const { token } = await issueSession(ACTIVO.id)
  const res = await handler({
    httpMethod: 'POST',
    headers: { authorization: `Bearer ${token}` },
    body: JSON.stringify({ montoMxn: 500, idempotencyKey: CLAVE }),
  })
  return { status: res.statusCode, cuerpo: JSON.parse(res.body) }
}

beforeEach(() => {
  vi.stubEnv('SESSION_SIGNING_KEY', claveDePrueba())
  vi.stubEnv('SUPABASE_URL', 'https://proyecto.supabase.co')
  vi.stubEnv('SUPABASE_SERVICE_KEY', 'service-role')
  vi.stubEnv('ETHERFUSE_API_KEY', 'api-key-de-prueba')
  vi.stubEnv('ETHERFUSE_ENV', 'sandbox')
  vi.stubGlobal('fetch', vi.fn(async (url) =>
    new URL(url).pathname === '/ramp/quote'
      ? respuesta({ quoteId: 'quote-1', targetAmount: '26', feeAmount: '5' })
      : respuesta({ onramp: { depositClabe: '646180000000000001', depositBankName: 'STP' } })
  ))
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('etherfuse-deposit: cuenta inactiva (SEC-04)', () => {
  it.each([
    ['dada de baja', { deleted_at: FECHA }, 'ACCOUNT_DEACTIVATED'],
    ['con la llave destruida', { key_destroyed_at: FECHA }, 'KEY_DESTROYED'],
  ])('cuenta %s → 403, sin orden y sin llamar a Etherfuse', async (_nombre, cambios, code) => {
    const r = await depositarComo(cambios)
    expect(r.status).toBe(403)
    expect(r.cuerpo.code).toBe(code)
    expect(base.datos.ordenes).toEqual([])
    expect(fetch).not.toHaveBeenCalled()
  })

  // El mock devuelve la fila completa aunque el select no pida la columna.
  // Sin esta prueba, quitar las columnas del select dejaría la comprobación
  // sin efecto en producción y las pruebas de arriba seguirían en verde.
  it('la consulta del usuario pide las columnas que revisa la comprobación', async () => {
    await depositarComo({})
    const columnas = base.llamadas.find((c) => c.metodo === 'select').args[0]
    expect(columnas).toContain('deleted_at')
    expect(columnas).toContain('key_destroyed_at')
  })

  it('control: una cuenta activa sí crea su orden', async () => {
    const r = await depositarComo({})
    expect(r.status).toBe(200)
    expect(base.datos.ordenes).toHaveLength(1)
  })
})
