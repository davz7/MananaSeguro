import { describe, it, expect } from 'vitest'
import * as sentryNode from './sentry.node.js'

describe('sentry.node.js — exports load test', () => {
  it('exporta Sentry', () => {
    expect(sentryNode.Sentry).toBeDefined()
    expect(typeof sentryNode.Sentry.init).toBe('function')
    expect(typeof sentryNode.Sentry.captureException).toBe('function')
    expect(typeof sentryNode.Sentry.flush).toBe('function')
  })

  it('exporta flushSentry', () => {
    expect(sentryNode.flushSentry).toBeDefined()
    expect(typeof sentryNode.flushSentry).toBe('function')
  })

  it('exporta withSentry', () => {
    expect(sentryNode.withSentry).toBeDefined()
    expect(typeof sentryNode.withSentry).toBe('function')
  })

  it('flushSentry no lanza aunque Sentry no esté inicializado', async () => {
    await expect(sentryNode.flushSentry(100)).resolves.toBeUndefined()
  })

  it('withSentry envuelve el handler y captura errores', async () => {
    const handler = sentryNode.withSentry(async () => {
      throw new Error('test error')
    })

    await expect(handler({}, {})).rejects.toThrow('test error')
  })
})