import { timingSafeEqual } from 'node:crypto'

/**
 * Embudo anónimo (T16). Lógica pura, sin red ni base de datos.
 */

export const PASOS = ['registro', 'perfil', 'meta', 'monto', 'deposito']
const PLATAFORMAS = ['android', 'ios', 'web']
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

/**
 * Valida el cuerpo de un evento. Devuelve solo los campos permitidos: si el
 * cliente manda algo más (un correo, un usuarioId), se descarta.
 * @returns {{ ok: true, evento: object } | { ok: false, error: string }}
 */
export function validarEvento(cuerpo) {
  if (!cuerpo || typeof cuerpo !== 'object' || Array.isArray(cuerpo)) {
    return { ok: false, error: 'El cuerpo debe ser un objeto JSON' }
  }
  const { instalacionId, paso, plataforma } = cuerpo
  if (typeof instalacionId !== 'string' || !UUID.test(instalacionId)) {
    return { ok: false, error: 'instalacionId debe ser un UUID' }
  }
  if (!PASOS.includes(paso)) {
    return { ok: false, error: `paso debe ser uno de: ${PASOS.join(', ')}` }
  }
  if (plataforma !== undefined && !PLATAFORMAS.includes(plataforma)) {
    return { ok: false, error: `plataforma debe ser una de: ${PLATAFORMAS.join(', ')}` }
  }
  return {
    ok: true,
    evento: {
      instalacion_id: instalacionId.toLowerCase(),
      paso,
      ...(plataforma ? { plataforma } : {}),
    },
  }
}

/**
 * Compara el token del tablero en tiempo constante. Falla cerrada: sin
 * token configurado nadie entra.
 */
export function tokenTableroValido(recibido, esperado = process.env.EMBUDO_TABLERO_TOKEN) {
  if (!esperado || esperado.length < 16 || typeof recibido !== 'string') return false
  const a = Buffer.from(recibido)
  const b = Buffer.from(esperado)
  return a.length === b.length && timingSafeEqual(a, b)
}

/** Agrega conversión respecto al primer paso y al paso anterior. */
export function calcularEmbudo(filas) {
  const porPaso = new Map(filas.map((f) => [f.paso, Number(f.instalaciones) || 0]))
  const base = porPaso.get('registro') ?? 0
  let anterior = null
  return PASOS.map((paso) => {
    const n = porPaso.get(paso) ?? 0
    const fila = {
      paso,
      instalaciones: n,
      desdeRegistro: base > 0 ? Math.round((n / base) * 1000) / 10 : null,
      desdeAnterior: anterior > 0 ? Math.round((n / anterior) * 1000) / 10 : null,
    }
    anterior = n
    return fila
  })
}
