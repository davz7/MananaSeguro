// src/lib/errores.js
//
// Texto de error para mostrar en pantalla, en el idioma del usuario.
//
//  1. Fallas de red con estado definido (ver tipoDeFalla):
//       sinConexion   → apiErrors.NETWORK_OFFLINE
//       tiempoAgotado → apiErrors.NETWORK_TIMEOUT
//       servidor      → apiErrors.SYSTEM ("error con el sistema")
//     El detalle técnico ya quedó en la consola (lib/api.js → registrarError).
//  2. Códigos que el backend define de forma cerrada (sign-intent, sesión,
//     órdenes de depósito): se traducen desde apiErrors.<CODE>.
//  3. Errores de negocio con mensaje del backend (p. ej. "Monto mínimo: $40 MXN")
//     o validaciones del propio front ({ message }): se muestran tal cual.

import { ABORTED, ApiError, NETWORK_OFFLINE, NETWORK_TIMEOUT } from './api'

const CODIGOS_TRADUCIDOS = new Set([
  'UNAUTHENTICATED',
  'INVALID_INTENT',
  'INSUFFICIENT_BALANCE',
  'AMOUNT_BELOW_MINIMUM',
  'TRUSTLINE_MISSING',
  'LOCK_ACTIVE',
  'LOAN_NOT_ELIGIBLE',
  'IN_PROGRESS',
  'ACCOUNT_DEACTIVATED',
  'KEY_DESTROYED',
  'ACCOUNT_NOT_FOUND',
  'SIMULATION_FAILED',
  'RATE_LIMITED',
  'SUBMISSION_FAILED',
  'TIMEOUT',
  'ORDEN_PENDIENTE',
  'IDEMPOTENCIA_CONFLICTO',
  'ORDEN_CERRADA',
])

/** Llave i18n del mensaje corto de cada tipo de falla. */
const MENSAJE_POR_TIPO = {
  sinConexion: 'apiErrors.NETWORK_OFFLINE',
  tiempoAgotado: 'apiErrors.NETWORK_TIMEOUT',
  servidor: 'apiErrors.SYSTEM',
}

/**
 * Tipo de falla de red, para mostrar el estado de error que corresponde.
 *
 * @returns {'sinConexion' | 'tiempoAgotado' | 'servidor' | null}
 *   null = no es una falla de red (error de negocio, validación…)
 */
export function tipoDeFalla(err) {
  if (!(err instanceof ApiError)) return null
  if (err.code === NETWORK_OFFLINE) return 'sinConexion'
  if (err.code === NETWORK_TIMEOUT || err.code === 'PROVEEDOR_TIMEOUT') return 'tiempoAgotado'
  // Código cerrado del backend (TIMEOUT 504, SUBMISSION_FAILED 502…): tiene
  // su propio texto, aunque el status sea 5xx.
  if (CODIGOS_TRADUCIDOS.has(err.code)) return null
  // 504 sin un código propio: el gateway (Netlify) cortó la función por tiempo.
  if (err.status === 504) return 'tiempoAgotado'
  if (err.code === 'PROVEEDOR_ERROR') return 'servidor'
  if (err.esDeSistema) return 'servidor'
  return null
}

/**
 * true si NO se sabe si la operación se aplicó en el servidor: hay que
 * volver a preguntar con la MISMA clave de idempotencia, nunca con otra.
 */
export function esResultadoIncierto(err) {
  if (!(err instanceof ApiError)) return false
  if (['TIMEOUT', 'IN_PROGRESS', 'ORDEN_PENDIENTE'].includes(err.code)) return true
  // Falla de red con la petición ya enviada: pudo llegar.
  if ((err.code === NETWORK_OFFLINE || err.code === NETWORK_TIMEOUT) && err.enviada !== false) return true
  // El gateway respondió en lugar de nuestra función (502/504 sin código propio).
  if ((err.status === 502 || err.status === 504) && !CODIGOS_TRADUCIDOS.has(err.code)
    && err.code !== 'PROVEEDOR_ERROR' && err.code !== 'PROVEEDOR_TIMEOUT') return true
  return false
}

/**
 * @param {unknown} err  ApiError, Error o { message } (validación local)
 * @param {(key: string) => string} t
 */
export function mensajeDeError(err, t) {
  if (!err) return ''

  if (err instanceof ApiError) {
    if (err.code === ABORTED) return ''
    const tipo = tipoDeFalla(err)
    if (tipo) return t(MENSAJE_POR_TIPO[tipo])
    if (err.code && CODIGOS_TRADUCIDOS.has(err.code)) return t(`apiErrors.${err.code}`)
    return err.message || t('apiErrors.SYSTEM')
  }

  // Excepción inesperada del código (TypeError, Error lanzado a mano…):
  // no se le enseña al usuario; se deja el tipo en consola.
  if (err instanceof Error) {
    console.error(`[App] ${err.name}: ${err.message}`, err)
    return t('apiErrors.SYSTEM')
  }

  // Validaciones del front: { message } con texto ya traducido
  return err.message || t('apiErrors.SYSTEM')
}
