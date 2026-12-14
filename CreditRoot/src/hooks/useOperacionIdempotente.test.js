import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { normalizarError, ApiError } from '../lib/api'
import { useOperacionIdempotente } from './useOperacionIdempotente'

// Respuesta incierta: se perdió la respuesta con la petición ya enviada.
const incierto = () => new ApiError({ status: 0, code: 'NETWORK_TIMEOUT', message: 'x' })
const rechazo = () => normalizarError(409, { ok: false, code: 'LOAN_NOT_ELIGIBLE', message: 'x' })

function montar(ejecutar, opciones = {}) {
  return renderHook(() => useOperacionIdempotente({
    clave: 'prueba',
    ejecutar,
    intervaloMs: 1_000,
    maxVerificacionMs: 10_000,
    ...opciones,
  }))
}

beforeEach(() => {
  localStorage.clear()
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('useOperacionIdempotente', () => {
  it('éxito: entrega la respuesta y no deja nada pendiente', async () => {
    const ejecutar = vi.fn(async () => ({ ok: true }))
    const alCompletar = vi.fn()
    const { result } = montar(ejecutar, { alCompletar })
    await act(() => result.current.enviar({ monto: 100 }))
    expect(alCompletar).toHaveBeenCalledWith({ ok: true }, { monto: 100 })
    expect(result.current.pendiente).toBeNull()
    expect(localStorage.length).toBe(0)
  })

  it('resultado incierto: verifica solo con la MISMA clave hasta confirmar', async () => {
    const claves = []
    let intentos = 0
    const ejecutar = vi.fn(async (_datos, key) => {
      claves.push(key)
      if (++intentos < 3) throw incierto()
      return { ok: true }
    })
    const alCompletar = vi.fn()
    const { result } = montar(ejecutar, { alCompletar })

    await act(() => result.current.enviar({ monto: 100 }))
    expect(result.current.verificando).toBe(true)

    await act(() => vi.advanceTimersByTimeAsync(1_000))
    await act(() => vi.advanceTimersByTimeAsync(1_000))

    expect(ejecutar).toHaveBeenCalledTimes(3)
    expect(new Set(claves).size).toBe(1)
    expect(alCompletar).toHaveBeenCalledTimes(1)
    expect(result.current.verificando).toBe(false)
  })

  it('la clave se guarda ANTES de enviar (sobrevive a cerrar la página)', async () => {
    let guardadaAlEnviar
    const ejecutar = vi.fn(async () => {
      guardadaAlEnviar = localStorage.getItem('ms_operacion:prueba')
      return { ok: true }
    })
    const { result } = montar(ejecutar)
    await act(() => result.current.enviar({ monto: 100 }))
    expect(JSON.parse(guardadaAlEnviar)).toMatchObject({ datos: { monto: 100 }, key: expect.any(String) })
  })

  it('retoma la verificación al volver a abrir la pantalla', async () => {
    localStorage.setItem('ms_operacion:prueba', JSON.stringify({
      key: 'clave-previa', datos: { monto: 100 }, verificandoDesde: Date.now(),
    }))
    const ejecutar = vi.fn(async () => ({ ok: true }))
    const { result } = montar(ejecutar)
    expect(result.current.verificando).toBe(true)
    await act(() => vi.advanceTimersByTimeAsync(1_000))
    expect(ejecutar).toHaveBeenCalledWith({ monto: 100 }, 'clave-previa')
  })

  it('rechazo definitivo: muestra el error y libera la clave', async () => {
    const ejecutar = vi.fn(async () => { throw rechazo() })
    const { result } = montar(ejecutar)
    await act(() => result.current.enviar({ monto: 100 }))
    expect(result.current.error.code).toBe('LOAN_NOT_ELIGIBLE')
    expect(result.current.verificando).toBe(false)
    expect(result.current.pendiente).toBeNull()
  })

  it('agotada la verificación conserva la clave: reintentar los mismos datos la reusa', async () => {
    const claves = []
    const ejecutar = vi.fn(async (_d, key) => { claves.push(key); throw incierto() })
    const { result } = montar(ejecutar, { maxVerificacionMs: 2_000 })

    await act(() => result.current.enviar({ monto: 100 }))
    await act(() => vi.advanceTimersByTimeAsync(1_000))
    await act(() => vi.advanceTimersByTimeAsync(1_000))

    expect(result.current.verificando).toBe(false)
    expect(result.current.error.code).toBe('NETWORK_TIMEOUT')
    expect(result.current.pendiente).toEqual({ monto: 100 })

    await act(() => result.current.enviar({ monto: 100 }))
    expect(new Set(claves).size).toBe(1)
  })

  it('otros datos generan una clave nueva', async () => {
    const claves = []
    const ejecutar = vi.fn(async (_d, key) => { claves.push(key); throw rechazo() })
    const { result } = montar(ejecutar)
    await act(() => result.current.enviar({ monto: 100 }))
    await act(() => result.current.enviar({ monto: 200 }))
    expect(new Set(claves).size).toBe(2)
  })

  it('detener deja de verificar pero conserva la clave', async () => {
    const ejecutar = vi.fn(async () => { throw incierto() })
    const { result } = montar(ejecutar)
    await act(() => result.current.enviar({ monto: 100 }))
    act(() => result.current.detener())
    await act(() => vi.advanceTimersByTimeAsync(5_000))
    expect(ejecutar).toHaveBeenCalledTimes(1)
    expect(result.current.pendiente).toEqual({ monto: 100 })
  })
})
