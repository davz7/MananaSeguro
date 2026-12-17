// SEC-05: Etherfuse puede entregar el mismo webhook más de una vez. El
// evento repetido debe responder 200 y no volver a acreditar en Stellar.
//
// Cubre entregas una después de otra. Dos entregas simultáneas son otro caso.
// Supabase y Stellar están simulados; secretos e ids son inventados.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { crearBaseFalsa } from '../_lib/testing/baseFalsa.js'
import { generaFirma } from '../_lib/webhookHarness.js'

let base

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => base.cliente,
}))

vi.mock('../_lib/soroban.js', () => ({
  ejecutarIntent: vi.fn(),
  IntentError: class IntentError extends Error {},
}))

const { handler } = await import('../etherfuse-webhook.js')
const { ejecutarIntent } = await import('../_lib/soroban.js')

const SECRETO = 'secreto-webhook-de-prueba'
const ORDEN = 'orden-falsa-0001'

const COMPLETED = {
  orderId: ORDEN,
  status: 'completed',
  updatedAt: '2026-12-01T10:05:00.000Z',
  amountInFiat: 500,
  amountInTokens: 26,
}

function entregar(data) {
  const payload = { type: 'order_updated', data }
  return handler({
    httpMethod: 'POST',
    headers: { 'x-signature': generaFirma(payload, SECRETO) },
    body: JSON.stringify(payload),
  })
}

const updates = () => base.llamadas.filter((c) => c.metodo === 'update').length

beforeEach(() => {
  vi.stubEnv('WEBHOOK_SECRET', SECRETO)
  vi.stubEnv('WEBHOOK_SECRET_2', '')
  vi.stubEnv('SUPABASE_URL', 'https://proyecto.supabase.co')
  vi.stubEnv('SUPABASE_SERVICE_KEY', 'service-role')
  base = crearBaseFalsa({
    tablas: {
      usuarios: [{ id: 'usuario-A', lock_years_default: 5 }],
      ordenes: [{
        order_id: ORDEN,
        usuario_id: 'usuario-A',
        status: 'funded',
        deposit_clabe: '646180000000000001',
        updated_at: '2026-12-01T10:02:00.000Z',
      }],
    },
  })
  ejecutarIntent.mockReset()
  ejecutarIntent.mockResolvedValue({ hash: 'hash-falso-abc123' })
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('etherfuse-webhook: evento repetido (SEC-05)', () => {
  it('el mismo completed dos veces → 200 en ambas y una sola acreditación', async () => {
    const primera = await entregar(COMPLETED)
    const updatesTrasLaPrimera = updates()
    const segunda = await entregar(COMPLETED)

    expect([primera.statusCode, segunda.statusCode]).toEqual([200, 200])
    expect(ejecutarIntent).toHaveBeenCalledTimes(1)
    expect(updates()).toBe(updatesTrasLaPrimera)
    expect(base.fila('ordenes', 'order_id', ORDEN)).toMatchObject({
      status: 'completed',
      stellar_tx_hash: 'hash-falso-abc123',
    })
  })

  // Supabase puede devolver la fecha con otro formato (+00:00 en vez de Z) y
  // entonces no coincide como texto: debe frenarlo la máquina de estados.
  it('repetido con la fecha en otro formato → tampoco acredita otra vez', async () => {
    await entregar(COMPLETED)
    await entregar({ ...COMPLETED, updatedAt: '2026-12-01T10:05:00+00:00' })
    expect(ejecutarIntent).toHaveBeenCalledTimes(1)
  })
})
