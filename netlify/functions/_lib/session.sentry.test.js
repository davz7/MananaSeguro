// netlify/functions/_lib/session.sentry.test.js
//
// Tests para verificar que Sentry captura errores de configuración en withSession
// (llave SESSION_SIGNING_KEY ausente o corta) pero NO captura SessionError de autenticación.

import { describe, it, expect, vi, beforeEach, afterEach, beforeAll } from 'vitest'
import { randomBytes } from 'node:crypto'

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

// Import mocked @sentry/node at top level
import * as SentryModule from '@sentry/node'
const Sentry = SentryModule.Sentry

import { SignJWT } from 'jose'

let withSession
let issueSession
let verifySession
let SessionError

// Generar llaves de prueba en tiempo de ejecución (evita gitleaks)
function makeTestKey() {
  return randomBytes(32).toString('hex')
}

const KEY = makeTestKey()

function bearer(token) {
  return { headers: { authorization: `Bearer ${token}` } }
}

beforeAll(async () => {
  vi.stubEnv('SESSION_SIGNING_KEY', KEY)
  ;({ withSession, issueSession, verifySession, SessionError } = await import('./session.js'))
})

beforeEach(() => {
  vi.stubEnv('SESSION_SIGNING_KEY', KEY)
  Sentry.captureException.mockClear()
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.useRealTimers()
})

describe('withSession — Sentry capture', () => {
  it('captura error de configuración (SESSION_SIGNING_KEY ausente) y responde 500', async () => {
    const handler = vi.fn()
    const { token } = await issueSession('user-1')

    delete process.env.SESSION_SIGNING_KEY

    const res = await withSession(handler)(bearer(token))

    expect(res.statusCode).toBe(500)
    expect(JSON.parse(res.body).code).toBe('INTERNAL')
    expect(handler).not.toHaveBeenCalled()

    expect(Sentry.captureException).toHaveBeenCalledOnce()
    const captured = Sentry.captureException.mock.calls[0][0]
    expect(captured).toBeInstanceOf(Error)
    expect(captured.message).toContain('SESSION_SIGNING_KEY')
  })

  it('captura error de configuración (SESSION_SIGNING_KEY demasiado corta) y responde 500', async () => {
    const handler = vi.fn()
    const { token } = await issueSession('user-1')

    process.env.SESSION_SIGNING_KEY = 'corta'

    const res = await withSession(handler)(bearer(token))

    expect(res.statusCode).toBe(500)
    expect(JSON.parse(res.body).code).toBe('INTERNAL')

    expect(Sentry.captureException).toHaveBeenCalledOnce()
    const captured = Sentry.captureException.mock.calls[0][0]
    expect(captured).toBeInstanceOf(Error)
    expect(captured.message).toContain('SESSION_SIGNING_KEY')
  })

  it('NO captura SessionError (falta token) y responde 401', async () => {
    const handler = vi.fn()

    const res = await withSession(handler)({ headers: {} })

    expect(res.statusCode).toBe(401)
    expect(JSON.parse(res.body).code).toBe('UNAUTHENTICATED')
    expect(handler).not.toHaveBeenCalled()

    expect(Sentry.captureException).not.toHaveBeenCalled()
  })

  it('NO captura SessionError (header no Bearer) y responde 401', async () => {
    const handler = vi.fn()

    const res = await withSession(handler)({ headers: { authorization: 'Basic abc' } })

    expect(res.statusCode).toBe(401)
    expect(JSON.parse(res.body).code).toBe('UNAUTHENTICATED')
    expect(Sentry.captureException).not.toHaveBeenCalled()
  })

  it('NO captura SessionError (token firmado con otra llave) y responde 401', async () => {
    const handler = vi.fn()
    const { token } = await issueSession('user-1')

    // Cambiar la llave DESPUÉS de emitir el token (llave distinta generada en runtime)
    process.env.SESSION_SIGNING_KEY = makeTestKey()

    const res = await withSession(handler)(bearer(token))

    expect(res.statusCode).toBe(401)
    expect(JSON.parse(res.body).code).toBe('UNAUTHENTICATED')
    expect(Sentry.captureException).not.toHaveBeenCalled()
  })

  it('NO captura SessionError (token expirado) y responde 401', async () => {
    const handler = vi.fn()
    const { token } = await issueSession('user-1', { ttlSeconds: 1 })
    vi.useFakeTimers()
    vi.setSystemTime(Date.now() + 5000)

    const res = await withSession(handler)(bearer(token))

    expect(res.statusCode).toBe(401)
    expect(JSON.parse(res.body).code).toBe('UNAUTHENTICATED')
    expect(Sentry.captureException).not.toHaveBeenCalled()
  })

  it('NO captura SessionError (token con alg none) y responde 401', async () => {
    const handler = vi.fn()
    const payload = Buffer.from(JSON.stringify({ sub: 'user-2', iss: 'manana-seguro' })).toString('base64url')
    const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url')
    const token = `${header}.${payload}.`

    const res = await withSession(handler)(bearer(token))

    expect(res.statusCode).toBe(401)
    expect(JSON.parse(res.body).code).toBe('UNAUTHENTICATED')
    expect(Sentry.captureException).not.toHaveBeenCalled()
  })

  it('NO captura SessionError (token de otro emisor) y responde 401', async () => {
    const handler = vi.fn()
    const token = await new SignJWT({})
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject('user-3')
      .setIssuer('otro-sistema')
      .setAudience('manana-seguro-app')
      .setExpirationTime('1h')
      .sign(new TextEncoder().encode(KEY))

    const res = await withSession(handler)(bearer(token))

    expect(res.statusCode).toBe(401)
    expect(JSON.parse(res.body).code).toBe('UNAUTHENTICATED')
    expect(Sentry.captureException).not.toHaveBeenCalled()
  })

  it('NO captura SessionError (token sin sub) y responde 401', async () => {
    const handler = vi.fn()
    const token = await new SignJWT({})
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuer('manana-seguro')
      .setAudience('manana-seguro-app')
      .setExpirationTime('1h')
      .sign(new TextEncoder().encode(KEY))

    const res = await withSession(handler)(bearer(token))

    expect(res.statusCode).toBe(401)
    expect(JSON.parse(res.body).code).toBe('UNAUTHENTICATED')
    expect(Sentry.captureException).not.toHaveBeenCalled()
  })
})