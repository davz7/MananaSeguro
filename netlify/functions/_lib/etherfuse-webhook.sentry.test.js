// netlify/functions/_lib/etherfuse-webhook.sentry.test.js
//
// Tests para verificar que Sentry captura errores en etherfuse-webhook.js
// sin alterar la respuesta HTTP (debe seguir siendo 200 { received: true }).

import { describe, it, expect, vi, beforeEach, afterEach, beforeAll } from 'vitest'
import { crearSupabaseMock } from './testing/supabaseMock.js'
import { generaFirma } from './webhookHarness.js'

// Mock @supabase/supabase-js - hoisted
vi.mock('@supabase/supabase-js', () => ({
  createClient: vi.fn(),
}))

// Mock @sentry/node - hoisted
vi.mock('@sentry/node', () => {
  const mockFlush = vi.fn().mockResolvedValue(undefined)
  const mockCaptureException = vi.fn()
  const mockInit = vi.fn()
  return {
    init: mockInit,
    captureException: mockCaptureException,
    flush: mockFlush,
    Sentry: {
      init: mockInit,
      captureException: mockCaptureException,
      flush: mockFlush,
    },
  }
})

// Mock soroban.js - hoisted
vi.mock('./soroban.js', () => {
  const mockEjecutarIntent = vi.fn()
  class MockIntentError extends Error {
    constructor(code, message) {
      super(message)
      this.name = 'IntentError'
      this.code = code
    }
  }
  return {
    ejecutarIntent: mockEjecutarIntent,
    IntentError: MockIntentError,
  }
})

// Import mocked modules at top level
import * as SentryModule from '@sentry/node'
import * as SorobanModule from './soroban.js'
import { createClient } from '@supabase/supabase-js'

const Sentry = SentryModule.Sentry
const ejecutarIntent = SorobanModule.ejecutarIntent
const IntentError = SorobanModule.IntentError

const SECRETO_FALSO='***'
const ORDEN_ID = 'orden-falsa-0001'
const USUARIO_FALSO = { id: 'usuario-falso-A', lock_years_default: 5 }

let handler
let mock
let ordenEnBase

function resolverBase(llamadas) {
  const inicio = llamadas.map((c) => c.metodo).lastIndexOf('from')
  const consulta = llamadas.slice(inicio)
  const tabla = consulta[0].args[0]
  const metodos = consulta.map((c) => c.metodo)

  if (metodos.includes('update')) return { data: null, error: null }
  if (tabla === 'ordenes') return { data: ordenEnBase, error: null }
  if (tabla === 'usuarios') return { data: USUARIO_FALSO, error: null }
  return { data: null, error: null }
}

function webhookFirmado(datosOrden) {
  const payload = { type: 'order_updated', data: datosOrden }
  return {
    httpMethod: 'POST',
    headers: { 'x-signature': generaFirma(payload, SECRETO_FALSO) },
    body: JSON.stringify(payload),
  }
}

beforeAll(async () => {
  ;({ handler } = await import('../etherfuse-webhook.js'))
})

beforeEach(() => {
  vi.stubEnv('WEBHOOK_SECRET', SECRETO_FALSO)
  vi.stubEnv('WEBHOOK_SECRET_2', '')
  vi.stubEnv('SUPABASE_URL', 'https://proyecto-falso.supabase.co')
  vi.stubEnv('SUPABASE_SERVICE_KEY', 'service-key-falsa')
  
  mock = crearSupabaseMock(resolverBase)
  createClient.mockReturnValue(mock.cliente)
  
  ejecutarIntent.mockReset()
  ejecutarIntent.mockResolvedValue({ hash: 'hash-falso-abc123' })
  Sentry.captureException.mockClear()
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('etherfuse-webhook — Sentry capture en handleOrderUpdated', () => {
  beforeEach(() => {
    ordenEnBase = {
      order_id: ORDEN_ID,
      status: 'funded',
      updated_at: '2026-10-01T10:02:00.000Z',
      usuario_id: USUARIO_FALSO.id,
    }
  })

  const completedPayload = {
    orderId: ORDEN_ID,
    status: 'completed',
    updatedAt: '2026-10-01T10:05:00.000Z',
    amountInFiat: 500,
    amountInTokens: 26,
  }

  it('captura IntentError de ejecutarIntent y responde 200', async () => {
    const intentError = new IntentError(
      'SIMULATION_FAILED',
      'Simulación fallida en contrato'
    )
    ejecutarIntent.mockRejectedValueOnce(intentError)

    const res = await handler(webhookFirmado(completedPayload))

    expect(res.statusCode).toBe(200)
    expect(JSON.parse(res.body)).toEqual({ received: true })
    expect(Sentry.captureException).toHaveBeenCalledOnce()
    expect(Sentry.captureException).toHaveBeenCalledWith(intentError)
  })

  it('captura error genérico de ejecutarIntent y responde 200', async () => {
    const genericError = new Error('Error de red Stellar')
    ejecutarIntent.mockRejectedValueOnce(genericError)

    const res = await handler(webhookFirmado(completedPayload))

    expect(res.statusCode).toBe(200)
    expect(JSON.parse(res.body)).toEqual({ received: true })
    expect(Sentry.captureException).toHaveBeenCalledOnce()
    expect(Sentry.captureException).toHaveBeenCalledWith(genericError)
  })
})

describe('etherfuse-webhook — Sentry capture en handlerImpl', () => {
  beforeEach(() => {
    ordenEnBase = {
      order_id: ORDEN_ID,
      status: 'funded',
      updated_at: '2026-10-01T10:02:00.000Z',
      usuario_id: USUARIO_FALSO.id,
    }
  })

  const completedPayload = {
    orderId: ORDEN_ID,
    status: 'completed',
    updatedAt: '2026-10-01T10:05:00.000Z',
    amountInFiat: 500,
    amountInTokens: 26,
  }

  it('captura error inesperado en procesamiento y responde 200', async () => {
    mock = crearSupabaseMock((llamadas) => {
      const inicio = llamadas.map((c) => c.metodo).lastIndexOf('from')
      const consulta = llamadas.slice(inicio)
      const tabla = consulta[0].args[0]
      if (tabla === 'ordenes') throw new Error('DB connection lost')
      return { data: null, error: null }
    })
    createClient.mockReturnValue(mock.cliente)

    const res = await handler(webhookFirmado(completedPayload))

    expect(res.statusCode).toBe(200)
    expect(JSON.parse(res.body)).toEqual({ received: true })
    expect(Sentry.captureException).toHaveBeenCalledOnce()
    expect(Sentry.captureException.mock.calls[0][0]).toBeInstanceOf(Error)
    expect(Sentry.captureException.mock.calls[0][0].message).toBe('DB connection lost')
  })

  it('captura error en handleKycUpdated y responde 200', async () => {
    const kycPayload = {
      customerId: 'cust-123',
      kycStatus: 'approved',
    }

    mock = crearSupabaseMock((llamadas) => {
      const inicio = llamadas.map((c) => c.metodo).lastIndexOf('from')
      const consulta = llamadas.slice(inicio)
      const tabla = consulta[0].args[0]
      if (tabla === 'usuarios') throw new Error('DB error on kyc')
      return { data: null, error: null }
    })
    createClient.mockReturnValue(mock.cliente)

    const res = await handler({
      httpMethod: 'POST',
      headers: { 'x-signature': generaFirma({ type: 'kyc_updated', data: kycPayload }, SECRETO_FALSO) },
      body: JSON.stringify({ type: 'kyc_updated', data: kycPayload }),
    })

    expect(res.statusCode).toBe(200)
    expect(JSON.parse(res.body)).toEqual({ received: true })
    expect(Sentry.captureException).toHaveBeenCalledOnce()
    expect(Sentry.captureException.mock.calls[0][0]).toBeInstanceOf(Error)
    expect(Sentry.captureException.mock.calls[0][0].message).toBe('DB error on kyc')
  })
})