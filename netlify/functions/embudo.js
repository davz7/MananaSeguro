// Embudo anónimo (T16).
//
// POST /api/embudo            Registra un paso. Requiere sesión (evita que
//                             cualquiera infle el embudo), pero NO guarda
//                             quién es: solo instalacionId aleatorio + paso.
//   { "instalacionId": "uuid", "paso": "registro|perfil|meta|monto|deposito",
//     "plataforma": "android|ios|web" }
//
// GET  /api/embudo/resumen    Conteos y conversión para el tablero.
//                             Cabecera x-tablero-token = EMBUDO_TABLERO_TOKEN.

import { createClient } from '@supabase/supabase-js'
import { createLogger } from './_lib/logger.js'
import { withSession } from './_lib/session.js'
import { calcularEmbudo, tokenTableroValido, validarEvento } from './_lib/embudo.js'
import { corsHeaders } from './_lib/cors.js'

const cabeceras = (event) =>
  corsHeaders(event, {
    methods: 'GET, POST, OPTIONS',
    headers: 'Content-Type, Authorization, x-tablero-token',
  })
const resp = (event, statusCode, cuerpo) => ({
  statusCode,
  headers: cabeceras(event),
  body: JSON.stringify(cuerpo),
})

export function crearHandler(obtenerSupabase = () =>
  createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY, {
    auth: { persistSession: false },
  })) {
  async function registrar(event) {
    const log = createLogger('embudo')
    let cuerpo
    try {
      cuerpo = JSON.parse(event.body || '{}')
    } catch {
      return resp(event, 400, { ok: false, error: 'El cuerpo no es JSON válido' })
    }
    const v = validarEvento(cuerpo)
    if (!v.ok) return resp(event, 400, { ok: false, error: v.error })

    // Idempotente: la misma instalación y paso cuentan una sola vez.
    const { error } = await obtenerSupabase()
      .from('eventos_embudo')
      .upsert(v.evento, { onConflict: 'instalacion_id,paso', ignoreDuplicates: true })
    if (error) {
      log.error('No se pudo registrar el evento', { paso: v.evento.paso, detail: error.message })
      return resp(event, 500, { ok: false, error: 'No se pudo registrar el evento' })
    }
    return resp(event, 200, { ok: true })
  }

  async function resumen(event) {
    const log = createLogger('embudo')
    const token = event.headers?.['x-tablero-token'] ?? event.headers?.['X-Tablero-Token']
    if (!tokenTableroValido(token)) {
      return resp(event, 401, { ok: false, error: 'Token del tablero inválido' })
    }
    const { data, error } = await obtenerSupabase()
      .from('embudo_resumen')
      .select('paso, instalaciones')
    if (error) {
      log.error('No se pudo leer el resumen', { detail: error.message })
      return resp(event, 500, { ok: false, error: 'No se pudo leer el embudo' })
    }
    return resp(event, 200, { ok: true, pasos: calcularEmbudo(data ?? []), generadoEn: new Date().toISOString() })
  }

  const registrarConSesion = withSession((event) => registrar(event))

  return async function handler(event, context) {
    if (event.httpMethod === 'OPTIONS') return { statusCode: 200, headers: cabeceras(event), body: '' }
    if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_KEY) {
      return resp(event, 500, { ok: false, error: 'Error de configuración del servidor' })
    }
    const ruta = event.path ?? ''
    if (event.httpMethod === 'GET' && ruta.endsWith('/resumen')) return resumen(event)
    if (event.httpMethod === 'POST') return registrarConSesion(event, context)
    return resp(event, 405, { ok: false, error: 'Método no permitido' })
  }
}

export const handler = crearHandler()
