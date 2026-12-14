// Variables de entorno requeridas:
//   SUPABASE_URL, SUPABASE_SERVICE_KEY
//   WEBHOOK_SECRET → secreto devuelto por Etherfuse al crear el webhook

import { createClient } from '@supabase/supabase-js'
import { createHmac, timingSafeEqual } from 'crypto'
import { createLogger, errorBody } from './_lib/logger.js'
import { canTransition } from './_lib/orderStateMachine.js'
import { ejecutarIntent, IntentError } from './_lib/soroban.js'
import { withSentry, Sentry, flushSentry } from './_lib/sentry.node.js'
import { consultarOrdenEtherfuse } from './_lib/etherfuse.js'

/**
 * El evento no se pudo procesar por una causa que puede resolverse sola
 * (p. ej. una orden que todavía no podemos asociar a un usuario). Se responde
 * con error para que Etherfuse reintente en lugar de perder el evento.
 */
class WebhookReintentable extends Error {}

/**
 * Llegó un order_updated de una orden que no está en Supabase: una orden
 * huérfana (se creó en Etherfuse pero su registro aquí no existe). Se
 * registra a nombre del usuario dueño del customerId para no perder el
 * depósito.
 *
 * @returns {Promise<object>} la fila creada (status 'creando')
 * @throws {WebhookReintentable} si no se puede identificar al usuario
 */
async function recuperarOrdenDesconocida(payload, supabase, log) {
  const { orderId, amountInFiat } = payload

  // La orden en Etherfuse trae la CLABE y, si el evento no lo trae, el customerId.
  let datos = null
  try {
    datos = await consultarOrdenEtherfuse(orderId)
  } catch (err) {
    log.warn('No se pudo consultar en Etherfuse la orden desconocida', { orderId, detail: err?.message })
  }

  const customerId = payload.customerId ?? datos?.customerId
  if (!customerId) {
    throw new WebhookReintentable('Orden desconocida sin customerId')
  }

  const { data: usuario } = await supabase
    .from('usuarios')
    .select('id')
    .eq('customer_id', customerId)
    .maybeSingle()

  if (!usuario) {
    throw new WebhookReintentable('Orden desconocida de un customerId sin usuario')
  }

  const fila = {
    usuario_id: usuario.id,
    order_id: orderId,
    monto_mxn: amountInFiat ?? datos?.amountInFiat ?? null,
    deposit_clabe: datos?.depositClabe ?? null,
    status: 'creando',
  }

  const { error } = await supabase.from('ordenes').insert(fila)
  if (error && error.code !== '23505') {
    throw new WebhookReintentable(`No se pudo registrar la orden recuperada: ${error.message}`)
  }

  log.warn('Orden huérfana recuperada desde el webhook', { orderId })
  return { ...fila, updated_at: null }
}


//  Constantes 

// Solo acepta POST — los webhooks siempre son POST
const CORS_HEADERS = {
  'Content-Type': 'application/json',
}

//  Verificación de firma HMAC-SHA256  

/**
 * Verifica la firma del webhook de Etherfuse.
 *
 * Etherfuse firma el body con HMAC-SHA256 usando el secreto devuelto
 * al crear el webhook (POST /ramp/webhook → { secret }).
 * La firma viene en el header X-Signature como hex.
 *
 * timingSafeEqual previene timing attacks — ISO 25010 Seguridad.
 */
function verificarFirma(body, firmaRecibida, secreto) {
  if (!firmaRecibida || !secreto) return false

  try {
    const firmaEsperada = createHmac('sha256', secreto)
      .update(body, 'utf8')
      .digest('hex')

    const bufferEsperado = Buffer.from(firmaEsperada, 'hex')
    const bufferRecibido = Buffer.from(firmaRecibida, 'hex')

    if (bufferEsperado.length !== bufferRecibido.length) return false

    return timingSafeEqual(bufferEsperado, bufferRecibido)
  } catch {
    return false
  }
}

//  Handlers por tipo de evento 

/**
 * kyc_updated: el usuario completó (o falló) el KYC en Etherfuse.
 * Actualiza kyc_status y bank_account_status en Supabase.
 */
async function handleKycUpdated(payload, supabase, log) {
  const { customerId, kycStatus, bankAccountId, bankAccountStatus } = payload

  if (!customerId) {
    log.warn('kyc_updated sin customerId')
    return
  }

  const updates = {
    kyc_status: kycStatus,       // 'approved' | 'rejected' | 'pending'
    updated_at: new Date().toISOString(),
  }

  if (bankAccountStatus) {
    updates.bank_account_status = bankAccountStatus
  }

  const { error } = await supabase
    .from('usuarios')
    .update(updates)
    .eq('customer_id', customerId)

  if (error) {
    log.error('Error actualizando KYC', { customerId, detail: error.message })
  } else {
    log.info('KYC actualizado', { customerId, kycStatus })
  }
}

/**
 * order_updated: una orden de depósito cambió de estado.
 * Estados: created → funded → completed
 * Cuando es 'completed', el usuario ya tiene sus CETES en Stellar.
 */
async function handleOrderUpdated(payload, supabase, log) {
  const { orderId, updatedAt, amountInFiat, amountInTokens, status, stellarClaimTransaction, confirmedTxSignature } = payload;

  if (!orderId) {
    log.warn('order_updated sin orderId')
    return
  }

  const updates = {
    status,
    updated_at: updatedAt,
  }

  let { data: ordenExistente } = await supabase
    .from('ordenes')
    .select('order_id, updated_at, status, usuario_id, deposit_clabe')
    .eq('order_id', orderId)
    .limit(1)
    .single()

  // Orden que Etherfuse conoce y nosotros no: antes se descartaba (null → funded
  // es una transición inválida) y el depósito del usuario nunca se acreditaba.
  if (!ordenExistente) {
    ordenExistente = await recuperarOrdenDesconocida({ ...payload, orderId }, supabase, log)
  }

  // Fila registrada antes de que Etherfuse confirmara: se completa la CLABE.
  if (ordenExistente.status === 'creando' && !ordenExistente.deposit_clabe) {
    try {
      const datos = await consultarOrdenEtherfuse(orderId)
      if (datos?.depositClabe) updates.deposit_clabe = datos.depositClabe
    } catch (err) {
      log.warn('No se pudo completar la CLABE de la orden', { orderId, detail: err?.message })
    }
  }

  if (stellarClaimTransaction) {
    updates.stellar_claim_transaction = stellarClaimTransaction
  }

  const esDuplicado = ordenExistente && status == ordenExistente.status && updatedAt == ordenExistente.updated_at

  if (esDuplicado) {
    log.info('Duplicado detectado, ignorando', { orderId })
  } else {
    const estadoActual = ordenExistente?.status ?? null

    if (!canTransition(estadoActual, status)) {
      log.warn('Transición inválida rechazada', { orderId, desde: estadoActual, hacia: status })
      return
    }

    const { error } = await supabase.from('ordenes').update(updates).eq('order_id', orderId)

    if (error) {
      log.error('Error actualizando orden', { orderId, detail: error.message })
    } else {
      log.info('Orden actualizada', { orderId, status })
    }

    if (status === 'completed') {
      const usuarioId = ordenExistente?.usuario_id

      if (!usuarioId) {
        log.error('Orden sin usuario_id, no se puede acreditar', { orderId })
        return
      }

      const { data: usuario, error: errorUsuario } = await supabase
        .from('usuarios')
        .select('*')
        .eq('id', usuarioId)
        .single()

      if (errorUsuario || !usuario) {
        log.error('Usuario no encontrado para acreditar', { orderId, usuarioId })
        return
      }

      try {
        const { hash } = await ejecutarIntent(
          { type: 'deposit', amountUsdc: amountInTokens, lockYears: usuario.lock_years_default ?? 5 },
          usuario
        )

        await supabase
          .from('ordenes')
          .update({ stellar_tx_hash: hash })
          .eq('order_id', orderId)

        log.info('Depósito acreditado en Stellar', { orderId, hash })
      } catch (err) {
        const codigo = err instanceof IntentError ? err.code : 'INTERNAL'
        Sentry.captureException(err)
        await flushSentry(2000)
        log.error('Fallo al acreditar en Stellar', { orderId, codigo, detail: err.message })
      }
    }
  }
}

//  Handler principal ──

async function handlerImpl(event) {
  const log = createLogger('etherfuse-webhook')

  // Solo acepta POST
  if (event.httpMethod !== 'POST') {
    return {
      statusCode: 405,
      headers: CORS_HEADERS,
      body: errorBody(log, 'Método no permitido'),
    }
  }

  // ── Verificar firma antes de cualquier procesamiento ─
  const firma = event.headers['x-signature'] || event.headers['X-Signature']
  const secreto1 = process.env.WEBHOOK_SECRET
  const secreto2 = process.env.WEBHOOK_SECRET_2

  if (!secreto1) {
    log.error('WEBHOOK_SECRET no configurado')
    return {
      statusCode: 500,
      headers: CORS_HEADERS,
      body: errorBody(log, 'Error de configuración'),
    }
  }

  const bodyRaw = event.body || ''

  // Verificar contra ambos secrets — cada eventType tiene el suyo
  const firmaValida = verificarFirma(bodyRaw, firma, secreto1) ||
    (secreto2 && verificarFirma(bodyRaw, firma, secreto2))

  if (!firmaValida) {
    log.warn('Firma inválida — posible request no autorizado')
    return {
      statusCode: 401,
      headers: CORS_HEADERS,
      body: errorBody(log, 'Firma inválida'),
    }
  }

  // ── Parsear payload ─
  let payload
  try {
    payload = JSON.parse(bodyRaw)
  } catch {
    return {
      statusCode: 400,
      headers: CORS_HEADERS,
      body: errorBody(log, 'Body inválido — se esperaba JSON'),
    }
  }

  const { type, data } = payload

  if (!type) {
    return {
      statusCode: 400,
      headers: CORS_HEADERS,
      body: errorBody(log, 'Falta campo "type" en el webhook'),
    }
  }

  log.info('Evento recibido', { type })

  // ── Responder 200 inmediatamente a Etherfuse 
  // ISO 25010 Fiabilidad: Etherfuse reintenta si no recibe 200 rápido.
  // Procesamos de forma síncrona pero respondemos antes de fallar.

  const supabase = createClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_SERVICE_KEY,
    { auth: { persistSession: false } }
  )

  try {
    switch (type) {
      case 'kyc_updated':
        await handleKycUpdated(data || payload, supabase, log)
        break

      case 'order_updated':
        await handleOrderUpdated(data || payload, supabase, log)
        break

      default:
        // Loguear eventos desconocidos sin fallar — futuros eventos de Etherfuse
        log.info('Evento no manejado (ignorado)', { type })
    }
  } catch (err) {
    if (err instanceof WebhookReintentable) {
      // Orden huérfana que todavía no se puede asociar: Etherfuse debe
      // reintentar el evento en lugar de que se pierda.
      log.error('Evento pendiente, se pide reintento', { type, detail: err.message })
      return {
        statusCode: 503,
        headers: CORS_HEADERS,
        body: errorBody(log, 'Evento no procesado todavía, reintentar'),
      }
    }
    // Loguear pero responder 200 de todas formas
    // Etherfuse no debe reintentar por errores internos nuestros
    Sentry.captureException(err)
    await flushSentry(2000)
    log.error('Error procesando evento', { type, detail: err.message })
  }

  return {
    statusCode: 200,
    headers: CORS_HEADERS,
    body: JSON.stringify({ received: true }),
  }
}

export const handler = withSentry(handlerImpl)