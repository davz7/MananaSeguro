import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, normalizarError } from './api'
import { esResultadoIncierto, mensajeDeError, tipoDeFalla } from './errores'

const t = (k) => `«${k}»`

describe('mensajeDeError', () => {
  beforeEach(() => vi.spyOn(console, 'error').mockImplementation(() => {}))
  afterEach(() => vi.restoreAllMocks())

  it('404 sin mensaje → "error con el sistema"', () => {
    expect(mensajeDeError(normalizarError(404, null), t)).toBe('«apiErrors.SYSTEM»')
  })

  it('5xx y 405 → "error con el sistema"', () => {
    expect(mensajeDeError(normalizarError(500, { error: 'Error interno' }), t)).toBe('«apiErrors.SYSTEM»')
    expect(mensajeDeError(normalizarError(405, { error: 'Método no permitido' }), t)).toBe('«apiErrors.SYSTEM»')
  })

  it('sin conexión y tiempo agotado tienen su propio texto', () => {
    const offline = new ApiError({ status: 0, code: 'NETWORK_OFFLINE', message: 'Failed to fetch' })
    const lento = new ApiError({ status: 0, code: 'NETWORK_TIMEOUT', message: 'Sin respuesta' })
    expect(mensajeDeError(offline, t)).toBe('«apiErrors.NETWORK_OFFLINE»')
    expect(mensajeDeError(lento, t)).toBe('«apiErrors.NETWORK_TIMEOUT»')
  })

  it('cancelada por la pantalla → sin texto', () => {
    expect(mensajeDeError(new ApiError({ status: 0, code: 'ABORTED', message: 'x' }), t)).toBe('')
  })

  it('códigos conocidos del backend → texto traducido', () => {
    expect(mensajeDeError(normalizarError(409, { ok: false, code: 'LOAN_NOT_ELIGIBLE', message: 'x' }), t))
      .toBe('«apiErrors.LOAN_NOT_ELIGIBLE»')
  })

  it('error de negocio con mensaje del backend → el mensaje', () => {
    expect(mensajeDeError(normalizarError(400, { error: 'Monto mínimo: $40 MXN' }), t)).toBe('Monto mínimo: $40 MXN')
  })

  it('excepción inesperada → "error con el sistema" y el tipo en consola', () => {
    expect(mensajeDeError(new TypeError('x is undefined'), t)).toBe('«apiErrors.SYSTEM»')
    expect(console.error).toHaveBeenCalledWith('[App] TypeError: x is undefined', expect.any(TypeError))
  })

  it('validación local { message } → el mensaje', () => {
    expect(mensajeDeError({ message: 'El monto mínimo es $40 MXN.' }, t)).toBe('El monto mínimo es $40 MXN.')
  })
})

const red = (code, extra = {}) => new ApiError({ status: 0, code, message: 'x', ...extra })

describe('tipoDeFalla — los tres estados de error de red', () => {
  it.each([
    ['sin conexión', red('NETWORK_OFFLINE'), 'sinConexion'],
    ['tiempo agotado del navegador', red('NETWORK_TIMEOUT'), 'tiempoAgotado'],
    ['504 del gateway (Netlify cortó la función)', normalizarError(504, null), 'tiempoAgotado'],
    ['proveedor lento (Etherfuse)', normalizarError(504, { error: 'x', code: 'PROVEEDOR_TIMEOUT' }), 'tiempoAgotado'],
    ['500 del servidor', normalizarError(500, { error: 'x' }), 'servidor'],
    ['502 sin cuerpo', normalizarError(502, null), 'servidor'],
    ['respuesta HTML (no JSON)', normalizarError(500, { textoCrudo: '<html>' }), 'servidor'],
    ['proveedor con error', normalizarError(502, { error: 'x', code: 'PROVEEDOR_ERROR' }), 'servidor'],
  ])('%s → %s', (_n, err, esperado) => {
    expect(tipoDeFalla(err)).toBe(esperado)
  })

  it('errores de negocio y validaciones no son fallas de red', () => {
    expect(tipoDeFalla(normalizarError(400, { error: 'Monto mínimo' }))).toBeNull()
    expect(tipoDeFalla(normalizarError(504, { ok: false, code: 'TIMEOUT', message: 'x' }))).toBeNull()
    expect(tipoDeFalla({ message: 'local' })).toBeNull()
  })
})

describe('esResultadoIncierto — cuándo verificar con la misma clave', () => {
  it.each([
    ['TIMEOUT de sign-intent', normalizarError(504, { ok: false, code: 'TIMEOUT', message: 'x' })],
    ['IN_PROGRESS', normalizarError(409, { ok: false, code: 'IN_PROGRESS', message: 'x' })],
    ['ORDEN_PENDIENTE', normalizarError(409, { error: 'x', code: 'ORDEN_PENDIENTE' })],
    ['red caída con la petición enviada', red('NETWORK_OFFLINE')],
    ['tiempo agotado en el navegador', red('NETWORK_TIMEOUT')],
    ['504 del gateway', normalizarError(504, null)],
    ['502 del gateway', normalizarError(502, null)],
  ])('%s → incierto', (_n, err) => {
    expect(esResultadoIncierto(err)).toBe(true)
  })

  it.each([
    ['offline antes de enviar', red('NETWORK_OFFLINE', { enviada: false })],
    ['rechazo de negocio', normalizarError(409, { ok: false, code: 'LOAN_NOT_ELIGIBLE', message: 'x' })],
    ['500 con mensaje', normalizarError(500, { error: 'x' })],
    ['proveedor rechazó (no se creó la orden)', normalizarError(502, { error: 'x', code: 'PROVEEDOR_ERROR' })],
    ['proveedor lento en la cotización (no se creó la orden)', normalizarError(504, { error: 'x', code: 'PROVEEDOR_TIMEOUT' })],
    ['SUBMISSION_FAILED', normalizarError(502, { ok: false, code: 'SUBMISSION_FAILED', message: 'x' })],
  ])('%s → definitivo', (_n, err) => {
    expect(esResultadoIncierto(err)).toBe(false)
  })
})
