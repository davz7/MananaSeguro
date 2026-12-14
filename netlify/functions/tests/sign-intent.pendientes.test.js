// D3 — Fallas de red sin operaciones huérfanas en la firma de intenciones
// (préstamo de emergencia, depósito, retiro).
//
// Se comprueba que el hash se guarda ANTES de enviar y que un reintento con
// la misma clave resuelve el resultado real consultando la red, en vez de
// quedarse en IN_PROGRESS para siempre.
//
// Soroban y Supabase están simulados; hashes y claves son inventados.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { issueSession } from '../_lib/session.js'
import { claveDePrueba } from '../_lib/testing/claves.js'
import { crearBaseFalsa } from '../_lib/testing/baseFalsa.js'

let base

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => base.cliente,
}))

vi.mock('../_lib/soroban.js', () => {
  class IntentError extends Error {
    constructor(code, message, { hash = null } = {}) {
      super(message)
      this.code = code
      this.hash = hash
    }
  }
  return {
    IntentError,
    TIMEOUT_TX_SEGUNDOS: 30,
    ejecutarIntent: vi.fn(),
    consultarEstadoTransaccion: vi.fn(),
  }
})

const { handler, VENCIMIENTO_TX_MS, ABANDONO_SIN_HASH_MS } = await import('../sign-intent.js')
const soroban = await import('../_lib/soroban.js')

const CLAVE = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
const HASH = 'f'.repeat(64)
const hace = (ms) => new Date(Date.now() - ms).toISOString()

async function firmar() {
  const { token } = await issueSession('usuario-A')
  const res = await handler({
    httpMethod: 'POST',
    headers: { authorization: `Bearer ${token}` },
    body: JSON.stringify({ intent: { type: 'request_loan', amountUsdc: 10 }, idempotencyKey: CLAVE }),
  })
  return { status: res.statusCode, cuerpo: JSON.parse(res.body) }
}

const intento = () => base.fila('intentos_firma', 'idempotency_key', CLAVE)

function sembrarIntento(fila) {
  base.datos.intentos_firma.push({
    idempotency_key: CLAVE,
    usuario_id: 'usuario-A',
    intent_type: 'request_loan',
    estado: 'en_proceso',
    tx_hash: null,
    error_code: null,
    ...fila,
  })
}

beforeEach(() => {
  vi.stubEnv('SESSION_SIGNING_KEY', claveDePrueba())
  vi.stubEnv('SUPABASE_URL', 'https://proyecto.supabase.co')
  vi.stubEnv('SUPABASE_SERVICE_KEY', 'service-role')
  base = crearBaseFalsa({
    tablas: { usuarios: [{ id: 'usuario-A', stellar_public_key: 'G...' }], intentos_firma: [] },
    llavePorTabla: { intentos_firma: 'idempotency_key' },
  })
  soroban.ejecutarIntent.mockReset()
  soroban.consultarEstadoTransaccion.mockReset()
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('sign-intent — el hash se guarda antes de enviar', () => {
  it('pasa alFirmar y el hash queda registrado antes de que termine el envío', async () => {
    let hashAlEnviar
    soroban.ejecutarIntent.mockImplementation(async (_i, _u, { alFirmar }) => {
      await alFirmar(HASH)
      hashAlEnviar = intento().tx_hash
      return { hash: HASH, intentType: 'request_loan' }
    })
    const r = await firmar()
    expect(r.status).toBe(200)
    expect(hashAlEnviar).toBe(HASH)
    expect(intento()).toMatchObject({ estado: 'completado', tx_hash: HASH })
  })

  it('TIMEOUT tras firmar → 504 con el hash y el intento sigue en_proceso (no fallido)', async () => {
    soroban.ejecutarIntent.mockImplementation(async (_i, _u, { alFirmar }) => {
      await alFirmar(HASH)
      throw new soroban.IntentError('TIMEOUT', 'no confirmó', { hash: HASH })
    })
    const r = await firmar()
    expect(r.status).toBe(504)
    expect(r.cuerpo).toMatchObject({ code: 'TIMEOUT', transactionHash: HASH })
    expect(intento()).toMatchObject({ estado: 'en_proceso', tx_hash: HASH })
  })

  it('si no se puede guardar el hash, alFirmar lanza (y soroban aborta sin enviar)', async () => {
    base.fallos['intentos_firma.update'] = { message: 'db caída' }
    let lanzo = false
    soroban.ejecutarIntent.mockImplementation(async (_i, _u, { alFirmar }) => {
      try { await alFirmar(HASH) } catch { lanzo = true }
      throw new soroban.IntentError('INTERNAL', 'No se pudo registrar el hash')
    })
    const r = await firmar()
    expect(lanzo).toBe(true)
    expect(r.cuerpo.code).toBe('INTERNAL')
  })
})

describe('sign-intent — reintento de un intento en_proceso con hash', () => {
  it('la red confirma SUCCESS → 200 con el hash y queda completado', async () => {
    sembrarIntento({ tx_hash: HASH, created_at: hace(5_000), updated_at: hace(5_000) })
    soroban.consultarEstadoTransaccion.mockResolvedValue('SUCCESS')
    const r = await firmar()
    expect(r.status).toBe(200)
    expect(r.cuerpo).toMatchObject({ ok: true, transactionHash: HASH, replayed: true })
    expect(intento().estado).toBe('completado')
    expect(soroban.ejecutarIntent).not.toHaveBeenCalled()
  })

  it('la red dice FAILED → SUBMISSION_FAILED y queda fallido (se puede intentar de nuevo con otra clave)', async () => {
    sembrarIntento({ tx_hash: HASH, created_at: hace(5_000), updated_at: hace(5_000) })
    soroban.consultarEstadoTransaccion.mockResolvedValue('FAILED')
    const r = await firmar()
    expect(r.cuerpo.code).toBe('SUBMISSION_FAILED')
    expect(intento().estado).toBe('fallido')
  })

  it('NOT_FOUND antes del vencimiento → sigue TIMEOUT (todavía puede entrar)', async () => {
    sembrarIntento({ tx_hash: HASH, created_at: hace(10_000), updated_at: hace(10_000) })
    soroban.consultarEstadoTransaccion.mockResolvedValue('NOT_FOUND')
    const r = await firmar()
    expect(r.status).toBe(504)
    expect(r.cuerpo).toMatchObject({ code: 'TIMEOUT', transactionHash: HASH })
    expect(intento().estado).toBe('en_proceso')
  })

  it('NOT_FOUND después del vencimiento → fallido: la red ya no puede aplicarla', async () => {
    const viejo = hace(VENCIMIENTO_TX_MS + 1_000)
    sembrarIntento({ tx_hash: HASH, created_at: viejo, updated_at: viejo })
    soroban.consultarEstadoTransaccion.mockResolvedValue('NOT_FOUND')
    const r = await firmar()
    expect(r.cuerpo.code).toBe('SUBMISSION_FAILED')
    expect(intento()).toMatchObject({ estado: 'fallido', error_code: 'SUBMISSION_FAILED' })
  })

  it('el RPC no responde → TIMEOUT y el intento no se toca', async () => {
    const viejo = hace(VENCIMIENTO_TX_MS + 1_000)
    sembrarIntento({ tx_hash: HASH, created_at: viejo, updated_at: viejo })
    soroban.consultarEstadoTransaccion.mockRejectedValue(new Error('ECONNRESET'))
    const r = await firmar()
    expect(r.cuerpo.code).toBe('TIMEOUT')
    expect(intento().estado).toBe('en_proceso')
  })
})

describe('sign-intent — reintento de un intento en_proceso sin hash', () => {
  it('reciente → IN_PROGRESS (la petición original puede seguir viva)', async () => {
    sembrarIntento({ created_at: hace(3_000) })
    const r = await firmar()
    expect(r.cuerpo.code).toBe('IN_PROGRESS')
    expect(soroban.consultarEstadoTransaccion).not.toHaveBeenCalled()
  })

  it('abandonado → se libera como fallido (nunca se envió: el hash se guarda antes)', async () => {
    sembrarIntento({ created_at: hace(ABANDONO_SIN_HASH_MS + 1_000) })
    const r = await firmar()
    expect(r.cuerpo.code).toBe('INTERNAL')
    expect(intento().estado).toBe('fallido')
  })
})
