import { describe, it, expect } from 'vitest'
import { Buffer } from 'node:buffer'
import { randomBytes } from 'node:crypto'
import { beforeSend } from './sentry.vite.js'
import { REDACTED } from '../../netlify/functions/_lib/redaction.js'

// Helper para generar una semilla de prueba con forma válida (nunca real)
// Copiada de netlify/functions/_lib/redaction.test.js para evitar acoplar apps
function makeTestSeed() {
  // S + [A-D] + 54 caracteres base32
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  let seed = 'S' + 'ABCD'[Math.floor(Math.random() * 4)]
  for (let i = 0; i < 54; i++) {
    seed += alphabet[Math.floor(Math.random() * alphabet.length)]
  }
  return seed
}

// Helper para generar un JWT falso en tiempo de ejecución (evita gitleaks)
// Une 3 partes con '.'; cada parte por separado no coincide con el patrón JWT
// Copiada de netlify/functions/_lib/redaction.test.js para evitar acoplar apps
function makeTestJwt() {
  const part1 = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url')
  const part2 = randomBytes(24).toString('base64url')
  const part3 = randomBytes(32).toString('base64url')
  return [part1, part2, part3].join('.')
}

function makeEvent(overrides = {}) {
  const seed = makeTestSeed()
  const jwt = makeTestJwt()
  return {
    user: { id: 'user-123' },
    request: {
      url: 'https://api.example.com/endpoint?token=secret123&foo=bar',
      query_string: 'token=secret123&foo=bar',
      headers: {
        Authorization: 'Bearer token123',
        Cookie: 'session=abc',
        'Content-Type': 'application/json',
      },
      cookies: 'session=abc; other=xyz',
      data: { password: 'secret', normal: 'value' },
    },
    message: 'Error with seed ' + seed,
    logentry: { message: 'Log entry with seed ' + seed },
    breadcrumbs: [
      { message: 'Bearer token123', data: { apiKey: 'key123' } },
      { message: jwt, data: { foo: 'bar' } },
      { message: 'https://api.example.com?token=secret123', data: {} },
      { message: 'Normal breadcrumb', data: { foo: 'bar' } },
    ],
    exception: {
      values: [
        {
          type: 'Error',
          value: 'Exception with seed ' + seed,
          stacktrace: {
            frames: [
              { filename: 'app.js', lineno: 10, colno: 5, vars: { secret: 'value', normal: 'ok' } },
              { filename: 'app.js', lineno: 20, colno: 3, vars: { apiKey: 'key456' } },
            ],
          },
        },
      ],
    },
    contexts: {
      react: { component: 'MyComponent' },
      custom: { password: 'should-be-redacted' },
    },
    extra: { mnemonic: 'word1 word2 word3', extraField: 'keep' },
    ...overrides,
  }
}

describe('sentry.vite.js — beforeSend', () => {
  it('redacta event.user.id con seed', () => {
    const seed = makeTestSeed()
    const event = makeEvent({ user: { id: 'user-' + seed } })
    const result = beforeSend(event)
    expect(result.user.id).toBe(REDACTED)
  })

  it('redacta request.url con query params sensibles', () => {
    const event = makeEvent()
    const result = beforeSend(event)
    expect(result.request.url).toContain('token=[REDACTED]')
    expect(result.request.url).toContain('foo=bar')
  })

  it('redacta request.query_string', () => {
    const event = makeEvent()
    const result = beforeSend(event)
    expect(result.request.query_string).toContain('token=[REDACTED]')
    expect(result.request.query_string).toContain('foo=bar')
  })

  it('redacta request.headers sensibles (Authorization, Cookie, etc.)', () => {
    const event = makeEvent()
    const result = beforeSend(event)
    expect(result.request.headers.Authorization).toBeUndefined()
    expect(result.request.headers.Cookie).toBeUndefined()
    expect(result.request.headers['Content-Type']).toBe('application/json')
  })

  it('redacta request.cookies', () => {
    const event = makeEvent()
    const result = beforeSend(event)
    expect(result.request.cookies).toBe('[REDACTED]')
  })

  it('redacta request.data', () => {
    const event = makeEvent()
    const result = beforeSend(event)
    expect(result.request.data.password).toBe('[REDACTED]')
    expect(result.request.data.normal).toBe('value')
  })

  it('redacta event.message con seed', () => {
    const event = makeEvent()
    const result = beforeSend(event)
    expect(result.message).toBe('[REDACTED]')
  })

  it('redacta event.logentry.message con seed', () => {
    const event = makeEvent()
    const result = beforeSend(event)
    expect(result.logentry.message).toBe('[REDACTED]')
  })

  it('redacta breadcrumbs (message + data) con seeds, Bearer, JWT, URL', () => {
    const event = makeEvent()
    const result = beforeSend(event)
    expect(result.breadcrumbs[0].message).toBe('Bearer [REDACTED]')
    expect(result.breadcrumbs[0].data.apiKey).toBe('[REDACTED]')
    expect(result.breadcrumbs[1].message).toBe('[REDACTED_JWT]')
    expect(result.breadcrumbs[1].data.foo).toBe('bar')
    expect(result.breadcrumbs[2].message).toContain('token=[REDACTED]')
    expect(result.breadcrumbs[3].message).toBe('Normal breadcrumb')
    expect(result.breadcrumbs[3].data.foo).toBe('bar')
  })

  it('redacta exceptions con stacktrace.frames.vars', () => {
    const event = makeEvent()
    const result = beforeSend(event)
    const frame0 = result.exception.values[0].stacktrace.frames[0]
    const frame1 = result.exception.values[0].stacktrace.frames[1]
    expect(result.exception.values[0].value).toBe('[REDACTED]')
    expect(frame0.vars.secret).toBe('[REDACTED]')
    expect(frame0.vars.normal).toBe('ok')
    expect(frame1.vars.apiKey).toBe('[REDACTED]')
  })

  it('redacta contexts (preserva react context)', () => {
    const event = makeEvent()
    const result = beforeSend(event)
    expect(result.contexts.custom.password).toBe('[REDACTED]')
    expect(result.contexts.react).toEqual({ component: 'MyComponent' })
  })

  it('redacta extra', () => {
    const event = makeEvent()
    const result = beforeSend(event)
    expect(result.extra.mnemonic).toBe('[REDACTED]')
    expect(result.extra.extraField).toBe('keep')
  })

  it('maneja evento sin request', () => {
    const event = { message: 'simple error' }
    const result = beforeSend(event)
    expect(result.message).toBe('simple error')
  })

  it('maneja evento sin user', () => {
    const event = makeEvent({ user: undefined })
    const result = beforeSend(event)
    expect(result.user).toBeUndefined()
  })

  it('maneja evento sin breadcrumbs', () => {
    const event = makeEvent({ breadcrumbs: undefined })
    const result = beforeSend(event)
    expect(result.breadcrumbs).toBeUndefined()
  })

  it('maneja evento sin exception', () => {
    const event = makeEvent({ exception: undefined })
    const result = beforeSend(event)
    expect(result.exception).toBeUndefined()
  })

  it('maneja evento sin contexts', () => {
    const event = makeEvent({ contexts: undefined })
    const result = beforeSend(event)
    expect(result.contexts).toBeUndefined()
  })

  it('maneja evento sin extra', () => {
    const event = makeEvent({ extra: undefined })
    const result = beforeSend(event)
    expect(result.extra).toBeUndefined()
  })

  it('maneja evento sin logentry', () => {
    const event = makeEvent({ logentry: undefined })
    const result = beforeSend(event)
    expect(result.logentry).toBeUndefined()
  })
})