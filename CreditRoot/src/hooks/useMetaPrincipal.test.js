import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import { listarMetas } from '../lib/endpoints'
import { useMetaPrincipal } from './useMetaPrincipal'

vi.mock('../lib/endpoints', () => ({
  listarMetas: vi.fn(),
}))

function createDeferred() {
  let resolve
  let reject
  const promise = new Promise((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

describe('useMetaPrincipal', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('starts with cargando true, meta null, and error null', () => {
    const deferred = createDeferred()
    listarMetas.mockReturnValueOnce(deferred.promise)

    const { result, unmount } = renderHook(() => useMetaPrincipal())

    expect(result.current.cargando).toBe(true)
    expect(result.current.meta).toBeNull()
    expect(result.current.error).toBeNull()
    expect(listarMetas).toHaveBeenCalledTimes(1)

    unmount()
  })

  it('sets meta to the principal goal on success', async () => {
    const secondary = { id: 'meta-1', nombre: 'Viaje', esPrincipal: false }
    const principal = { id: 'meta-2', nombre: 'Retiro', esPrincipal: true }
    listarMetas.mockResolvedValueOnce([secondary, principal])

    const { result } = renderHook(() => useMetaPrincipal())

    await waitFor(() => {
      expect(result.current.cargando).toBe(false)
    })

    expect(result.current.meta).toEqual(principal)
    expect(result.current.error).toBeNull()
  })

  it('falls back to the first goal when none is marked as principal', async () => {
    const first = { id: 'meta-1', nombre: 'Retiro', esPrincipal: false }
    const second = { id: 'meta-2', nombre: 'Fondo', esPrincipal: false }
    listarMetas.mockResolvedValueOnce([first, second])

    const { result } = renderHook(() => useMetaPrincipal())

    await waitFor(() => {
      expect(result.current.cargando).toBe(false)
    })

    expect(result.current.meta).toEqual(first)
    expect(result.current.error).toBeNull()
  })

  it('sets meta to null when listarMetas resolves with an empty list', async () => {
    listarMetas.mockResolvedValueOnce([])

    const { result } = renderHook(() => useMetaPrincipal())

    await waitFor(() => {
      expect(result.current.cargando).toBe(false)
    })

    expect(result.current.meta).toBeNull()
    expect(result.current.error).toBeNull()
  })

  it('sets error and keeps meta null when listarMetas rejects', async () => {
    const apiError = new Error('failed to load goals')
    listarMetas.mockRejectedValueOnce(apiError)

    const { result } = renderHook(() => useMetaPrincipal())

    await waitFor(() => {
      expect(result.current.cargando).toBe(false)
    })

    expect(result.current.error).toBe(apiError)
    expect(result.current.meta).toBeNull()
  })

  it('ignores a resolved response that arrives after unmount without warnings', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const deferred = createDeferred()
    listarMetas.mockReturnValueOnce(deferred.promise)

    const { result, unmount } = renderHook(() => useMetaPrincipal())
    expect(result.current.cargando).toBe(true)

    unmount()

    await act(async () => {
      deferred.resolve([{ id: 'meta-1', nombre: 'Retiro', esPrincipal: true }])
      await deferred.promise
      // Flush chained .then/.catch/.finally microtasks after unmount.
      await new Promise((r) => setTimeout(r, 0))
    })

    expect(result.current.cargando).toBe(true)
    expect(result.current.meta).toBeNull()
    expect(result.current.error).toBeNull()
    expect(errorSpy).not.toHaveBeenCalled()
  })

  it('ignores a rejected response that arrives after unmount without warnings', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const deferred = createDeferred()
    listarMetas.mockReturnValueOnce(deferred.promise)

    const { result, unmount } = renderHook(() => useMetaPrincipal())
    unmount()

    await act(async () => {
      deferred.reject(new Error('late failure'))
      await deferred.promise.catch(() => {})
      // Flush chained .catch/.finally microtasks after unmount.
      await new Promise((r) => setTimeout(r, 0))
    })

    expect(result.current.cargando).toBe(true)
    expect(result.current.meta).toBeNull()
    expect(result.current.error).toBeNull()
    expect(errorSpy).not.toHaveBeenCalled()
  })

  it('exposes setMeta to update the current goal', async () => {
    const initial = { id: 'meta-1', nombre: 'Retiro', esPrincipal: true }
    const updated = { id: 'meta-1', nombre: 'Retiro actualizado', esPrincipal: true }
    listarMetas.mockResolvedValueOnce([initial])

    const { result } = renderHook(() => useMetaPrincipal())

    await waitFor(() => {
      expect(result.current.cargando).toBe(false)
    })

    act(() => {
      result.current.setMeta(updated)
    })

    expect(result.current.meta).toEqual(updated)
  })
})
