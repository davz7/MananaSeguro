import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { useExchangeRate } from './useExchangeRate'

const CACHE_KEY = 'ms_exchange_rate'
const TTL_MS = 1000 * 60 * 60 * 4
const NOW = new Date('2026-12-19T12:00:00Z')

async function flush() {
  await act(async () => {})
}

describe('useExchangeRate', () => {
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

  it('uses a fresh cache without calling fetch', async () => {
    localStorage.setItem(
      CACHE_KEY,
      JSON.stringify({ rate: 17.25, ts: NOW.getTime() - 60_000 }),
    )
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    const { result } = renderHook(() => useExchangeRate())
    await flush()

    expect(fetchMock).not.toHaveBeenCalled()
    expect(result.current).toEqual({ usdMxn: 17.25, loading: false, isLive: true })
  })

  it('fetches when the cache is stale and stores the result', async () => {
    localStorage.setItem(
      CACHE_KEY,
      JSON.stringify({ rate: 16.9, ts: NOW.getTime() - TTL_MS - 1 }),
    )
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ usdMxn: 17.8, source: 'banxico' }),
    })
    vi.stubGlobal('fetch', fetchMock)

    const { result } = renderHook(() => useExchangeRate())
    await flush()

    expect(fetchMock).toHaveBeenCalledWith('/api/exchange-rate')
    expect(result.current).toEqual({ usdMxn: 17.8, loading: false, isLive: true })
    expect(JSON.parse(localStorage.getItem(CACHE_KEY))).toEqual({
      rate: 17.8,
      ts: NOW.getTime(),
    })
  })

  it('falls back without throwing on a non-OK response', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: false, status: 503, json: async () => ({}) }),
    )

    const { result } = renderHook(() => useExchangeRate())
    await flush()

    expect(result.current).toEqual({ usdMxn: 17.5, loading: false, isLive: false })
  })

  it('falls back without throwing on a network error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))

    const { result } = renderHook(() => useExchangeRate())
    await flush()

    expect(result.current).toEqual({ usdMxn: 17.5, loading: false, isLive: false })
  })
})
