// netlify/functions/_lib/ordenesDeposito.js
//
// Resolución de órdenes de depósito en estado `creando`.
//
// Una fila queda en `creando` cuando se registró en Supabase pero no se
// supo si Etherfuse creó la orden (tiempo agotado, 5xx, la función se
// cortó por el límite de Netlify...). Como el orderId lo elegimos nosotros,
// siempre se puede preguntar a Etherfuse por él y salir de la duda:
//
//   existe en Etherfuse   → se guarda la CLABE y su estado real
//   no existe (404)       → si la petición original ya murió, se descarta
//   no se puede saber     → se deja como está y se reintenta después
//
// Nada aquí lanza: quien llama (listado, reintento, barrido) nunca debe
// fallar porque Etherfuse esté lento.

import { consultarOrdenEtherfuse } from './etherfuse.js'

// Antes de esto la petición que creó la fila puede seguir viva (límite de
// Netlify: 10 s). Resolverla en ese lapso podría pisar su resultado.
export const ORDEN_EN_CURSO_MS = 15_000

// Etherfuse dijo que la orden no existe y la petición original murió hace
// más de esto: ya no va a aparecer. Se descarta como fallida.
export const ORDEN_DESCARTE_MS = 60_000

// Estados de Etherfuse que se pueden copiar tal cual. `completed` se guarda
// como `funded`: la acreditación en Stellar solo la dispara el webhook
// `completed`, y así no se salta.
const ESTADO_DESDE_ETHERFUSE = {
  created: 'created',
  funded: 'funded',
  completed: 'funded',
  failed: 'failed',
  cancelled: 'cancelled',
}

function edadMs(fila) {
  const t = Date.parse(fila?.updated_at ?? fila?.created_at ?? '')
  return Number.isFinite(t) ? Date.now() - t : Infinity
}

/**
 * @param {object} args
 * @param {object} args.supabase
 * @param {object} args.fila   fila de `ordenes` con status 'creando'
 * @param {object} args.log
 * @param {typeof consultarOrdenEtherfuse} [args.consultar]  inyectable en pruebas
 * @returns {Promise<{ resultado: 'resuelta' | 'descartada' | 'pendiente', fila: object }>}
 */
export async function resolverOrdenCreando({ supabase, fila, log, consultar = consultarOrdenEtherfuse }) {
  if (fila?.status !== 'creando') return { resultado: 'resuelta', fila }
  if (edadMs(fila) < ORDEN_EN_CURSO_MS) return { resultado: 'pendiente', fila }

  let orden
  try {
    orden = await consultar(fila.order_id)
  } catch (err) {
    log.warn('No se pudo consultar la orden pendiente en Etherfuse', {
      orderId: fila.order_id,
      detail: err?.message?.slice(0, 200),
    })
    return { resultado: 'pendiente', fila }
  }

  const ahora = new Date().toISOString()

  if (orden) {
    const status = ESTADO_DESDE_ETHERFUSE[orden.status] ?? 'created'
    const cambios = {
      status,
      deposit_clabe: orden.depositClabe ?? fila.deposit_clabe ?? null,
      updated_at: ahora,
    }
    // Solo si sigue en `creando`: si el webhook llegó primero, gana él.
    const { error } = await supabase
      .from('ordenes')
      .update(cambios)
      .eq('order_id', fila.order_id)
      .eq('status', 'creando')
    if (error) {
      log.error('No se pudo guardar la orden recuperada', { orderId: fila.order_id, detail: error.message })
      return { resultado: 'pendiente', fila }
    }
    log.warn('Orden pendiente recuperada desde Etherfuse', { orderId: fila.order_id, status })
    return { resultado: 'resuelta', fila: { ...fila, ...cambios } }
  }

  if (edadMs(fila) < ORDEN_DESCARTE_MS) return { resultado: 'pendiente', fila }

  const { error } = await supabase
    .from('ordenes')
    .update({ status: 'failed', updated_at: ahora })
    .eq('order_id', fila.order_id)
    .eq('status', 'creando')
  if (error) {
    log.error('No se pudo descartar la orden pendiente', { orderId: fila.order_id, detail: error.message })
    return { resultado: 'pendiente', fila }
  }
  log.info('Orden pendiente descartada: Etherfuse no la creó', { orderId: fila.order_id })
  return { resultado: 'descartada', fila: { ...fila, status: 'failed', updated_at: ahora } }
}

/**
 * Una fila `failed` sin CLABE nunca existió en Etherfuse: se descartó o
 * Etherfuse rechazó crearla. Es ruido para el usuario y se puede reutilizar
 * su orderId en un reintento.
 */
export function nuncaExistioEnEtherfuse(fila) {
  return fila?.status === 'failed' && !fila?.deposit_clabe
}
