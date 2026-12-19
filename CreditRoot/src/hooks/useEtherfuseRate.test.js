import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { useEtherfuseRate } from './useEtherfuseRate'
import { MANANA_SEGURO_RATES } from '../data/retirementContent'

const CACHE_KEY = 'manana_seguro_cetes_rate'
const TTL_MS = 1000 * 60 * 60 * 24
const NOW = new Date('2026-12-19T12:00:00Z')

async function flush() {
  await act(async () => {})
}

describe('useEtherfuseRate', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
    localStorage.clear()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('uses a fresh cache without calling fetch and keeps its timestamp', async () => {
    const ts = NOW.getTime() - 60_000
    localStorage.setItem(CACHE_KEY, JSON.stringify({ rate: 7.1, ts }))
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    const { result } = renderHook(() => useEtherfuseRate())
    await flush()

    expect(fetchMock).not.toHaveBeenCalled()
    expect(result.current.cetesRate).toBe(7.1)
    expect(result.current.isLive).toBe(true)
    expect(result.current.loading).toBe(false)
    expect(result.current.error).toBeNull()
    expect(result.current.lastUpdated).toEqual(new Date(ts))
  })

  it('fetches when the cache is stale and stores the result', async () => {
    localStorage.setItem(
      CACHE_KEY,
      JSON.stringify({ rate: 6.9, ts: NOW.getTime() - TTL_MS - 1 }),
    )
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ rate: 7.25 }),
    })
    vi.stubGlobal('fetch', fetchMock)

    const { result } = renderHook(() => useEtherfuseRate())
    await flush()

    expect(fetchMock).toHaveBeenCalledWith('/api/cetes-rate')
    expect(result.current.cetesRate).toBe(7.25)
    expect(result.current.isLive).toBe(true)
    expect(result.current.loading).toBe(false)
    expect(result.current.error).toBeNull()
    expect(JSON.parse(localStorage.getItem(CACHE_KEY))).toEqual({
      rate: 7.25,
      ts: NOW.getTime(),
    })
  })

  it('falls back without throwing on a non-OK response', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: false, status: 500, json: async () => ({}) }),
    )

    const { result } = renderHook(() => useEtherfuseRate())
    await flush()

    expect(result.current.cetesRate).toBe(MANANA_SEGURO_RATES.cetesRate)
    expect(result.current.isLive).toBe(false)
    expect(result.current.loading).toBe(false)
    expect(result.current.error).toBe('HTTP 500')
  })

  it('falls back without throwing on a network error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))

    const { result } = renderHook(() => useEtherfuseRate())
    await flush()

    expect(result.current.cetesRate).toBe(MANANA_SEGURO_RATES.cetesRate)
    expect(result.current.isLive).toBe(false)
    expect(result.current.loading).toBe(false)
    expect(result.current.error).toBe('offline')
  })
})
