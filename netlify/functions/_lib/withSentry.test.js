import { describe, it, expect, vi, beforeEach, afterEach, beforeAll } from 'vitest'

// Mock @sentry/node ANTES de importar sentry.node.js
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

// Import the module under test once
let flushSentry
let withSentry

beforeAll(async () => {
  ;({ flushSentry, withSentry } = await import('./sentry.node.js'))
})

beforeEach(() => {
  vi.clearAllMocks()
  // Restore Sentry.flush in case it was modified
  Sentry.flush.mockResolvedValue(undefined)
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('withSentry', () => {
  it('llama al handler y devuelve su resultado cuando no hay error', async () => {
    const handler = vi.fn(async () => ({ statusCode: 200, body: 'ok' }))
    const wrapped = withSentry(handler)

    const res = await wrapped({}, {})

    expect(handler).toHaveBeenCalledOnce()
    expect(res).toEqual({ statusCode: 200, body: 'ok' })
    expect(Sentry.captureException).not.toHaveBeenCalled()
    expect(Sentry.flush).not.toHaveBeenCalled()
  })

  it('captura excepción en Sentry, hace flush y propaga el error', async () => {
    const error = new Error('fallo de prueba')
    const handler = vi.fn(async () => {
      throw error
    })
    const wrapped = withSentry(handler)

    await expect(wrapped({}, {})).rejects.toThrow('fallo de prueba')

    expect(handler).toHaveBeenCalledOnce()
    expect(Sentry.captureException).toHaveBeenCalledOnce()
    expect(Sentry.captureException).toHaveBeenCalledWith(error)
    expect(Sentry.flush).toHaveBeenCalledOnce()
    expect(Sentry.flush).toHaveBeenCalledWith(2000)
  })

  it('flushSentry no lanza aunque Sentry.flush falle', async () => {
    const error = new Error('fallo')
    const handler = vi.fn(async () => { throw error })
    const wrapped = withSentry(handler)

    Sentry.flush.mockRejectedValueOnce(new Error('flush failed'))

    await expect(wrapped({}, {})).rejects.toThrow('fallo')

    expect(Sentry.flush).toHaveBeenCalledOnce()
  })
})

describe('flushSentry', () => {
  it('llama a Sentry.flush con timeout por defecto', async () => {
    await flushSentry()
    expect(Sentry.flush).toHaveBeenCalledWith(2000)
  })

  it('llama a Sentry.flush con timeout personalizado', async () => {
    await flushSentry(5000)
    expect(Sentry.flush).toHaveBeenCalledWith(5000)
  })

  it('no lanza si Sentry.flush no es función', async () => {
    const originalFlush = Sentry.flush
    Sentry.flush = undefined
    await expect(flushSentry()).resolves.toBeUndefined()
    Sentry.flush = originalFlush
  })

  it('no lanza si Sentry.flush rechaza', async () => {
    Sentry.flush.mockRejectedValueOnce(new Error('flush error'))
    await expect(flushSentry()).resolves.toBeUndefined()
  })
})