// src/lib/endpoints.js
//
// Una función por endpoint del backend. Las pantallas importan de aquí y
// nunca arman URLs ni parsean respuestas por su cuenta.

import { apiJson } from './api'
import { fromMetaForm, toMeta, toOrden } from './mappers'

const conId = (base, id) => `${base}?id=${encodeURIComponent(id)}`

// Tiempos límite por endpoint. Los que dependen de servicios externos son
// mayores que el límite de Netlify (10 s): así responde el servidor (o su
// gateway) antes de que el navegador corte sin saber qué pasó.
const TIMEOUT_ETHERFUSE_MS = 25_000
const TIMEOUT_FIRMA_MS = 30_000

//  Auth

/** @returns {Promise<{ usuario, sesion: { token, expiresAt }, esNuevo: boolean }>} */
export function autenticarConGoogle(idToken) {
  return apiJson('/api/auth/google', { method: 'POST', body: { idToken }, auth: false })
}

//  KYC / onboarding Etherfuse

/**
 * Si el KYC ya está aprobado responde { yaCompletado: true, kycStatus, bankAccountStatus }.
 * Si no, { onboardingUrl, expiraEn, kycStatus }.
 */
export function iniciarOnboarding() {
  return apiJson('/api/etherfuse/onboarding', { method: 'POST', timeoutMs: TIMEOUT_ETHERFUSE_MS })
}

//  Metas
// PATCH y DELETE usan ?id= (el backend no lee el id del path).

export async function listarMetas() {
  const data = await apiJson('/api/metas')
  return (data?.metas ?? []).map(toMeta)
}

export async function crearMeta(meta) {
  const data = await apiJson('/api/metas', { method: 'POST', body: fromMetaForm(meta) })
  return toMeta(data?.meta)
}

export async function actualizarMeta(id, cambios) {
  const data = await apiJson(conId('/api/metas', id), { method: 'PATCH', body: fromMetaForm(cambios) })
  return toMeta(data?.meta)
}

export function eliminarMeta(id) {
  return apiJson(conId('/api/metas', id), { method: 'DELETE' })
}

//  Depósitos SPEI

/**
 * Pide al backend firmar y enviar una intención al contrato (firma custodial).
 * Tipos: deposit {amountUsdc, lockYears} · withdraw · request_loan {amountUsdc} · repay_loan
 * Al reintentar la MISMA operación hay que reusar la misma idempotencyKey.
 * @returns {Promise<{ ok: true, transactionHash: string, intentType: string, replayed?: boolean }>}
 */
export function firmarIntencion(intent, idempotencyKey) {
  return apiJson('/api/sign-intent', {
    method: 'POST',
    body: { intent, idempotencyKey },
    timeoutMs: TIMEOUT_FIRMA_MS,
  })
}

export function nuevaIdempotencyKey() {
  return globalThis.crypto.randomUUID()
}

/**
 * Crea la orden en Etherfuse y devuelve la CLABE única de esa orden.
 * La idempotencyKey se usa como id de la orden: reintentar con la MISMA
 * clave nunca crea una segunda orden (devuelve la misma CLABE).
 * @param {number} montoMxn
 * @param {string} idempotencyKey  UUID
 */
export function crearDeposito(montoMxn, idempotencyKey) {
  return apiJson('/api/etherfuse/deposit', {
    method: 'POST',
    body: { montoMxn: Number(montoMxn), idempotencyKey },
    timeoutMs: TIMEOUT_ETHERFUSE_MS,
  })
}

export async function obtenerOrden(orderId) {
  const data = await apiJson(`/api/etherfuse/order-status?orderId=${encodeURIComponent(orderId)}`)
  return toOrden(data)
}

export async function listarOrdenes() {
  const data = await apiJson('/api/etherfuse/order-status')
  return {
    ordenes: (data?.ordenes ?? []).map(toOrden),
    totalMxn: Number(data?.totalMxn ?? 0),
    totalCompletadas: Number(data?.totalCompletadas ?? 0),
  }
}
