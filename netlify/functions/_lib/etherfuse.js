// netlify/functions/_lib/etherfuse.js
//
// Cliente mínimo de la API de Etherfuse (rampa MXN → CETES).
//
// Lo importante aquí es CÓMO falla. Para no dejar órdenes huérfanas hay que
// distinguir dos tipos de error:
//
//   rechazo  (incierto = false) → Etherfuse respondió que no (4xx).
//                                 Se sabe con certeza que no se creó nada.
//   incierto (incierto = true)  → sin respuesta, tiempo agotado, 5xx o una
//                                 respuesta exitosa que no se pudo leer.
//                                 La operación PUDO haberse aplicado.
//
// Quien llama decide qué hacer con cada uno: un rechazo se puede marcar
// como fallido; un incierto se deja pendiente y se resuelve consultando la
// orden por su id (consultarOrdenEtherfuse).

// Cada llamada tiene que caber, junto con las demás de la misma petición,
// en el límite de 10 s de una función síncrona de Netlify.
export const ETHERFUSE_TIMEOUT_MS = Number(process.env.ETHERFUSE_TIMEOUT_MS) || 3_500

export function etherfuseBase() {
  return process.env.ETHERFUSE_ENV === 'production'
    ? 'https://api.etherfuse.com'
    : 'https://api.sand.etherfuse.com'
}

export class EtherfuseError extends Error {
  /**
   * @param {string} message
   * @param {{ incierto: boolean, status?: number|null, tiempoAgotado?: boolean }} datos
   */
  constructor(message, { incierto, status = null, tiempoAgotado = false }) {
    super(message)
    this.name = 'EtherfuseError'
    this.incierto = incierto
    this.status = status
    this.tiempoAgotado = tiempoAgotado
  }
}

function leerJson(texto) {
  if (!texto) return { ok: true, valor: null }
  try {
    return { ok: true, valor: JSON.parse(texto) }
  } catch {
    return { ok: false, valor: null }
  }
}

/**
 * Llama a Etherfuse con tiempo límite y clasifica el fallo.
 *
 * @param {string} path  p. ej. '/ramp/quote'
 * @param {{ method?: string, body?: unknown, timeoutMs?: number }} [opciones]
 * @returns {Promise<any>} cuerpo JSON de la respuesta
 * @throws {EtherfuseError}
 */
export async function llamarEtherfuse(path, { method = 'GET', body, timeoutMs = ETHERFUSE_TIMEOUT_MS } = {}) {
  const apiKey = process.env.ETHERFUSE_API_KEY
  if (!apiKey) {
    // Sin credencial no se llega a llamar: es seguro que no se creó nada.
    throw new EtherfuseError('ETHERFUSE_API_KEY no configurada', { incierto: false })
  }

  const controller = new AbortController()
  const temporizador = setTimeout(() => controller.abort(), timeoutMs)

  try {
    let res
    let texto
    try {
      res = await fetch(`${etherfuseBase()}${path}`, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: apiKey, // sin prefijo Bearer — docs de Etherfuse
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      })
      texto = await res.text()
    } catch (err) {
      const tiempoAgotado = err?.name === 'AbortError' || controller.signal.aborted
      throw new EtherfuseError(
        tiempoAgotado
          ? `Etherfuse no respondió en ${timeoutMs} ms`
          : `Sin respuesta de Etherfuse: ${err?.message ?? 'error de red'}`,
        { incierto: true, tiempoAgotado }
      )
    }

    const json = leerJson(texto)

    if (res.ok) {
      if (!json.ok) {
        // Respondió que sí pero no se puede leer qué creó.
        throw new EtherfuseError('Respuesta de Etherfuse ilegible', { incierto: true, status: res.status })
      }
      return json.valor
    }

    const mensaje = json.valor?.message || json.valor?.error || `HTTP ${res.status}`
    // 408 y 5xx: Etherfuse pudo haber procesado la petición antes de fallar.
    const incierto = res.status >= 500 || res.status === 408
    throw new EtherfuseError(`Etherfuse: ${mensaje}`, { incierto, status: res.status })
  } finally {
    clearTimeout(temporizador)
  }
}

/**
 * Normaliza una orden de Etherfuse. La API anida los datos bajo `onramp`
 * en la creación; se aceptan también la forma plana y `order`.
 */
export function datosDeOrden(data) {
  const d = data?.onramp ?? data?.order ?? data ?? {}
  return {
    orderId: d.orderId ?? d.order_id ?? null,
    status: d.status ?? null,
    depositClabe: d.depositClabe ?? d.deposit_clabe ?? null,
    depositBankName: d.depositBankName ?? null,
    customerId: d.customerId ?? d.customer_id ?? null,
    amountInFiat: d.amountInFiat ?? d.sourceAmount ?? null,
  }
}

/**
 * Consulta una orden por el id que le asignamos al crearla.
 *
 * @returns {Promise<ReturnType<typeof datosDeOrden> | null>} null si Etherfuse
 *   confirma que no existe (404).
 * @throws {EtherfuseError} si no se puede saber.
 */
export async function consultarOrdenEtherfuse(orderId, opciones) {
  try {
    const data = await llamarEtherfuse(`/ramp/order/${encodeURIComponent(orderId)}`, opciones)
    return datosDeOrden(data)
  } catch (err) {
    if (err instanceof EtherfuseError && err.status === 404) return null
    throw err
  }
}
