// netlify/functions/etherfuse-deposit.js
//
//  ISO 25010
// Seguridad:      Verifica KYC aprobado antes de crear orden. Valida montos.
//                 La orden se crea SIEMPRE para el usuario del token: el
//                 cuerpo ya no puede designar a otro titular.
// Fiabilidad:     Sin órdenes huérfanas. La fila se registra en Supabase
//                 ANTES de pedir la orden a Etherfuse (estado `creando`), con
//                 un orderId que elegimos nosotros. Si Etherfuse tarda, la
//                 función se corta o la respuesta se pierde, la orden se
//                 resuelve después consultándola por ese id
//                 (_lib/ordenesDeposito.js).
// Idempotencia:   El navegador manda un idempotencyKey (UUID) que se usa como
//                 orderId. Reintentar con la misma clave nunca crea una
//                 segunda orden: devuelve la misma CLABE.
// Eficiencia:     Tiempo límite por llamada a Etherfuse; todo cabe en los
//                 10 s de una función síncrona de Netlify.
//
// Responsabilidad: crear una orden de depósito (quote + order) en Etherfuse
// y guardarla en Supabase. Devuelve la CLABE de depósito al frontend.
//
// Variables de entorno requeridas:
//   SUPABASE_URL, SUPABASE_SERVICE_KEY, ETHERFUSE_API_KEY, ETHERFUSE_ENV

import { createClient } from '@supabase/supabase-js'
import { randomUUID } from 'crypto'
import {
  validateAmount,
  validateKyc,
  validateUserId
} from './_lib/depositValidation.js'
import { createLogger, errorBody } from './_lib/logger.js'
import { withSession } from './_lib/session.js'
import { datosDeOrden, llamarEtherfuse } from './_lib/etherfuse.js'
import { nuncaExistioEnEtherfuse, resolverOrdenCreando } from './_lib/ordenesDeposito.js'
import { corsHeaders } from './_lib/cors.js'
import { assertPuedeOperar, CuentaInactivaError } from './_lib/cuenta.js'

//  Constantes

const cabeceras = (event) =>
  corsHeaders(event, {
    methods: 'POST, OPTIONS',
    headers: 'Content-Type, Authorization',
  })

// Identificador del activo CETES en Stellar
// Formato: CODE:ISSUER — verificar en docs de Etherfuse para producción
const CETES_ASSET_STELLAR = 'CETES:GC3CW7EDYRTWQ635VDIGY6S4ZUF5L6TQ7AA4MWS7LEQDBLUSZXV7UPS4'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const COLUMNAS_ORDEN = 'order_id, usuario_id, status, monto_mxn, deposit_clabe, created_at, updated_at'

//  Respuestas

function json(statusCode, body) {
  return { statusCode, body }
}

/** Orden lista: la CLABE a la que el usuario hace el SPEI. */
function respuestaOrden({ orderId, depositClabe, depositBankName, depositAccountHolder, montoMxn, status, quote, replayed }) {
  return json(200, JSON.stringify({
    orderId,
    // La CLABE a la que el usuario hace el SPEI — única por orden
    depositClabe,
    depositBankName: depositBankName || 'STP',
    depositAccountHolder: depositAccountHolder || 'Etherfuse MX',
    // El usuario debe transferir EXACTAMENTE este monto
    montoExactoMxn: montoMxn,
    // Cuánto CETES recibirá y fee de Etherfuse (solo al crear)
    targetAmount: quote?.targetAmount,
    feeAmount: quote?.feeAmount,
    status,
    ...(replayed ? { replayed: true } : {}),
    // Instrucción clara para el usuario
    instruccion: `Transfiere exactamente $${montoMxn.toLocaleString('es-MX')} MXN desde tu banco a la CLABE indicada. El monto debe ser exacto.`,
  }))
}

/**
 * No se sabe todavía si Etherfuse creó la orden. El cliente debe reintentar
 * con la MISMA clave: el reintento devuelve la CLABE en cuanto se resuelva.
 */
function respuestaPendiente(log) {
  return json(409, errorBody(log, 'Tu orden se está verificando. Reintenta en unos segundos.', {
    code: 'ORDEN_PENDIENTE',
  }))
}

/** Fallo de Etherfuse en el que es seguro que no se creó ninguna orden. */
function respuestaSinOrden(log, err) {
  // 504 si fue tiempo agotado (el cliente lo muestra como "tardó demasiado"),
  // 502 si Etherfuse respondió con error.
  const statusCode = err?.tiempoAgotado ? 504 : 502
  return json(statusCode, errorBody(log, 'No se pudo crear la orden de depósito. Intenta de nuevo.', {
    code: err?.tiempoAgotado ? 'PROVEEDOR_TIMEOUT' : 'PROVEEDOR_ERROR',
    detalle: process.env.ETHERFUSE_ENV === 'sandbox' ? err?.message : undefined,
  }))
}

//  Persistencia

async function actualizarOrden(supabase, orderId, cambios) {
  return supabase
    .from('ordenes')
    .update({ ...cambios, updated_at: new Date().toISOString() })
    .eq('order_id', orderId)
}

/**
 * Busca una orden previa con la misma clave y decide qué hacer.
 * @returns {Promise<{ respuesta?: object, reutilizar?: boolean }>}
 *   respuesta → devolverla tal cual; reutilizar → la fila existe y se puede
 *   volver a intentar la creación con el mismo orderId.
 */
async function revisarOrdenPrevia({ supabase, orderId, usuarioId, montoMxn, log }) {
  const { data: previa, error } = await supabase
    .from('ordenes')
    .select(COLUMNAS_ORDEN)
    .eq('order_id', orderId)
    .maybeSingle()

  if (error) {
    log.error('Error consultando orden previa', { orderId, detail: error.message })
    return { respuesta: json(500, errorBody(log, 'No se pudo crear la orden de depósito')) }
  }
  if (!previa) return {}

  // La clave es de otro usuario o se usó con otro monto: no se reutiliza.
  if (previa.usuario_id !== usuarioId || Number(previa.monto_mxn) !== montoMxn) {
    return {
      respuesta: json(409, errorBody(log, 'Esta solicitud ya se usó con otros datos. Genera un nuevo depósito.', {
        code: 'IDEMPOTENCIA_CONFLICTO',
      })),
    }
  }

  let fila = previa
  if (fila.status === 'creando') {
    const r = await resolverOrdenCreando({ supabase, fila, log })
    if (r.resultado === 'pendiente') return { respuesta: respuestaPendiente(log) }
    fila = r.fila
  }

  if (nuncaExistioEnEtherfuse(fila)) return { reutilizar: true }

  if (fila.deposit_clabe && ['created', 'funded', 'completed'].includes(fila.status)) {
    log.info('Reintento idempotente de depósito', { orderId })
    return {
      respuesta: respuestaOrden({
        orderId,
        depositClabe: fila.deposit_clabe,
        montoMxn,
        status: fila.status,
        replayed: true,
      }),
    }
  }

  // failed/cancelled con CLABE: la orden existió y ya no está activa.
  return {
    respuesta: json(409, errorBody(log, 'Esta orden ya no está activa. Genera un nuevo depósito.', {
      code: 'ORDEN_CERRADA',
    })),
  }
}

//  Handler principal ──

async function handlerConSesion(event, usuarioId) {
  const log = createLogger('etherfuse-deposit')

  if (event.httpMethod !== 'POST') {
    return json(405, errorBody(log, 'Método no permitido'))
  }

  // ── Validar env ──
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_KEY || !process.env.ETHERFUSE_API_KEY) {
    log.error('Variables de entorno faltantes')
    return json(500, errorBody(log, 'Error de configuración del servidor'))
  }

  // ── Parsear y validar body
  // usuarioId NO se lee del cuerpo: viene del token de sesión.
  let montoMxn
  let orderId
  try {
    const body = JSON.parse(event.body || '{}')
    montoMxn = Number(body.montoMxn)

    validateUserId(usuarioId)
    validateAmount(montoMxn)

    if (body.idempotencyKey !== undefined) {
      if (typeof body.idempotencyKey !== 'string' || !UUID.test(body.idempotencyKey)) {
        throw new Error('idempotencyKey debe ser un UUID')
      }
      orderId = body.idempotencyKey.toLowerCase()
    } else {
      // Clientes viejos sin clave: funciona, pero sin protección ante reintentos.
      orderId = randomUUID()
    }
  } catch (err) {
    return json(400, errorBody(log, err.message))
  }

  const supabase = createClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_SERVICE_KEY,
    { auth: { persistSession: false } }
  )

  try {
    // ── Verificar usuario y estado de KYC ──
    const { data: usuario, error: errorUsuario } = await supabase
      .from('usuarios')
      .select('id, email, customer_id, bank_account_id, stellar_public_key, kyc_status, bank_account_status, deleted_at, key_destroyed_at')
      .eq('id', usuarioId)
      .single()

    if (errorUsuario || !usuario) {
      return json(404, errorBody(log, 'Usuario no encontrado'))
    }

    // ── Seguridad (SEC-04): una cuenta dada de baja o con su llave destruida
    // no deposita, aunque presente un token válido emitido antes de la baja.
    try {
      assertPuedeOperar(usuario)
    } catch (err) {
      if (err instanceof CuentaInactivaError) {
        return json(403, errorBody(log, err.message, { code: err.code }))
      }
      throw err
    }

    // ── Seguridad: bloquear depósito si KYC no está aprobado ─
    try {
      validateKyc(usuario.kyc_status)
    } catch {
      return json(403, errorBody(log, 'KYC pendiente', {
        mensaje: 'Debes completar la verificación de identidad antes de depositar.',
        kycStatus: usuario.kyc_status,
      }))
    }

    if (usuario.bank_account_status !== 'active') {
      return json(403, errorBody(log, 'Cuenta bancaria pendiente', {
        mensaje: 'Tu cuenta bancaria aún está en verificación. Intenta en unos minutos.',
        bankAccountStatus: usuario.bank_account_status,
      }))
    }

    // ── Paso 0: idempotencia y registro previo ─
    // La fila existe ANTES de llamar a Etherfuse. Si falla este registro,
    // no se llama a Etherfuse y no puede quedar nada huérfano.
    const previa = await revisarOrdenPrevia({ supabase, orderId, usuarioId, montoMxn, log })
    if (previa.respuesta) return previa.respuesta

    if (previa.reutilizar) {
      const { error } = await actualizarOrden(supabase, orderId, { status: 'creando' })
      if (error) {
        log.error('No se pudo reabrir la orden', { orderId, detail: error.message })
        return json(500, errorBody(log, 'No se pudo crear la orden de depósito'))
      }
    } else {
      const { error: errorRegistro } = await supabase
        .from('ordenes')
        .insert({
          usuario_id: usuarioId,
          order_id: orderId,
          monto_mxn: montoMxn,
          deposit_clabe: null,
          status: 'creando',
        })

      if (errorRegistro) {
        // 23505: otra petición con la misma clave la registró primero.
        if (errorRegistro.code === '23505') return respuestaPendiente(log)
        log.error('No se pudo registrar la orden', { orderId, detail: errorRegistro.message })
        return json(500, errorBody(log, 'No se pudo crear la orden de depósito'))
      }
    }

    // ── Paso 1: crear quote en Etherfuse ─
    // Una cotización no es una orden: si falla (por lo que sea) es seguro
    // que no hay orden en Etherfuse y la fila se marca fallida.
    const quoteId = randomUUID()
    let quote
    try {
      quote = await llamarEtherfuse('/ramp/quote', {
        method: 'POST',
        body: {
          quoteId,
          customerId: usuario.customer_id,
          blockchain: 'stellar',
          quoteAssets: {
            type: 'onramp',
            sourceAsset: 'MXN',
            targetAsset: CETES_ASSET_STELLAR,
          },
          sourceAmount: String(montoMxn),
          walletAddress: usuario.stellar_public_key,
        },
      })
    } catch (err) {
      log.warn('Etherfuse no creó la cotización', { orderId, incierto: err?.incierto, detail: err?.message })
      await actualizarOrden(supabase, orderId, { status: 'failed' })
      return respuestaSinOrden(log, err)
    }

    const quoteFinal = quote?.quoteId || quoteId
    log.info('Quote creado', { quoteId: quoteFinal, montoMxn })

    // ── Paso 2: crear orden en Etherfuse ─
    // POST /ramp/order — devuelve depositClabe (CLABE única por orden)
    let orden
    try {
      orden = await llamarEtherfuse('/ramp/order', {
        method: 'POST',
        body: {
          orderId,
          bankAccountId: usuario.bank_account_id,
          // Usamos publicKey directamente en lugar de cryptoWalletId
          // según docs: one or the other is required
          publicKey: usuario.stellar_public_key,
          quoteId: quoteFinal,
        },
      })
    } catch (err) {
      if (err?.incierto) {
        // Etherfuse PUDO crearla. La fila queda en `creando` y se resuelve
        // consultando la orden por su id; el cliente reintenta con la misma clave.
        log.warn('Resultado incierto al crear la orden', { orderId, detail: err.message })
        await actualizarOrden(supabase, orderId, { etherfuse_quote_id: quoteFinal })
        return respuestaPendiente(log)
      }
      log.warn('Etherfuse rechazó la orden', { orderId, detail: err?.message })
      await actualizarOrden(supabase, orderId, { status: 'failed', etherfuse_quote_id: quoteFinal })
      return respuestaSinOrden(log, err)
    }

    const datos = datosDeOrden(orden)
    if (!datos.depositClabe) {
      // Respondió que sí pero sin CLABE: la orden puede existir. Se resuelve después.
      log.error('Etherfuse no devolvió depositClabe', { orderId })
      await actualizarOrden(supabase, orderId, { etherfuse_quote_id: quoteFinal })
      return respuestaPendiente(log)
    }

    log.info('Orden creada', { orderId, depositClabe: datos.depositClabe })

    // ── Paso 3: confirmar la orden en Supabase
    const { error: errorOrden } = await actualizarOrden(supabase, orderId, {
      status: 'created',
      deposit_clabe: datos.depositClabe,
      etherfuse_quote_id: quoteFinal,
    })

    if (errorOrden) {
      // La fila ya existe en `creando`: no es huérfana. El listado, el
      // barrido programado o el webhook la completan desde Etherfuse.
      log.error('No se pudo confirmar la orden; queda en creando', { orderId, detail: errorOrden.message })
    }

    // ── Respuesta al frontend
    return respuestaOrden({
      orderId,
      depositClabe: datos.depositClabe,
      depositBankName: datos.depositBankName,
      depositAccountHolder: orden?.onramp?.depositAccountHolder ?? orden?.depositAccountHolder,
      montoMxn,
      status: 'created',
      quote,
    })

  } catch (err) {
    log.error('Error creando depósito', { detail: err.message })
    return json(500, errorBody(log, 'No se pudo crear la orden de depósito', {
      detalle: process.env.ETHERFUSE_ENV === 'sandbox' ? err.message : undefined,
    }))
  }
}

export async function handler(event, context) {
  const headers = cabeceras(event)
  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 200, headers, body: '' }
  }
  return withSession(async (evt, usuarioId) => {
    const res = await handlerConSesion(evt, usuarioId)
    return { ...res, headers }
  })(event, context)
}
