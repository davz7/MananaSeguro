import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { readRateCache, writeRateCache } from './rateCache'

const KEY = 'test_rate'
const TTL_MS = 1000 * 60 * 60 * 4
const NOW = new Date('2026-12-19T12:00:00Z')

describe('rateCache', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
    localStorage.clear()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('returns a fresh cached rate with its timestamp', () => {
    const ts = NOW.getTime() - 60_000
    localStorage.setItem(KEY, JSON.stringify({ rate: 17.25, ts }))

    expect(readRateCache(KEY, TTL_MS)).toEqual({ rate: 17.25, ts })
  })

  it('returns null when there is no cached value', () => {
    expect(readRateCache(KEY, TTL_MS)).toBeNull()
  })

  it('returns null for an expired cache', () => {
    const ts = NOW.getTime() - TTL_MS - 1
    localStorage.setItem(KEY, JSON.stringify({ rate: 17.25, ts }))

    expect(readRateCache(KEY, TTL_MS)).toBeNull()
  })

  it('still returns the cache exactly at the TTL boundary', () => {
    const ts = NOW.getTime() - TTL_MS
    localStorage.setItem(KEY, JSON.stringify({ rate: 17.25, ts }))

    expect(readRateCache(KEY, TTL_MS)).toEqual({ rate: 17.25, ts })
  })

  it('returns null for corrupt JSON', () => {
    localStorage.setItem(KEY, '{not json')

    expect(readRateCache(KEY, TTL_MS)).toBeNull()
  })

  it('returns null when the cached shape is wrong', () => {
    localStorage.setItem(KEY, JSON.stringify({ rate: '17.25' }))

    expect(readRateCache(KEY, TTL_MS)).toBeNull()
  })

  it('does not crash when localStorage.getItem throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })

    expect(readRateCache(KEY, TTL_MS)).toBeNull()
  })

  it('writes the rate with the current timestamp', () => {
    writeRateCache(KEY, 18.1)

    expect(JSON.parse(localStorage.getItem(KEY))).toEqual({
      rate: 18.1,
      ts: NOW.getTime(),
    })
  })

  it('does not crash when localStorage.setItem throws', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota')
    })

    expect(() => writeRateCache(KEY, 18.1)).not.toThrow()
  })
})
