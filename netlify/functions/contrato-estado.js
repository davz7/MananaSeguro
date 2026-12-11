// Estado del usuario de la sesión en el contrato (T09).
//
// GET /api/contrato/estado   (sin parámetros)
//
// Lee de la red el saldo, la fecha de desbloqueo, la meta, el número de
// depósitos y el préstamo. Solo lectura: no firma ni envía nada. La
// dirección sale del usuario de la sesión, nunca de un parámetro.

import { createClient } from '@supabase/supabase-js'
import { createLogger } from './_lib/logger.js'
import { withSession } from './_lib/session.js'
import { CONTRACT_ID, NETWORK_PASSPHRASE, USDC_CONTRACT_ID, obtenerRpc } from './_lib/soroban.js'
import { leerEstadoContrato, LecturaError } from './_lib/lecturaContrato.js'

const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
}

const respuesta = (statusCode, cuerpo) => ({
  statusCode,
  headers: CORS_HEADERS,
  body: JSON.stringify(cuerpo),
})

export function dependenciasReales() {
  return {
    supabase: createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY, {
      auth: { persistSession: false },
    }),
    rpc: obtenerRpc(),
    contratoId: CONTRACT_ID,
    passphrase: NETWORK_PASSPHRASE,
    // Para devolver también el USDC disponible en la cuenta (disponibleUsdc).
    usdcContratoId: USDC_CONTRACT_ID,
  }
}

export function crearHandler(obtenerDependencias = dependenciasReales) {
  async function conSesion(event, usuarioId) {
    const log = createLogger('contrato-estado')

    if (event.httpMethod !== 'GET') {
      return respuesta(405, { ok: false, code: 'INTERNAL', message: 'Método no permitido' })
    }
    if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_KEY) {
      log.error('Variables de Supabase no configuradas')
      return respuesta(500, { ok: false, code: 'INTERNAL', message: 'Ocurrió un error inesperado.' })
    }

    const { supabase, ...red } = obtenerDependencias()

    const { data: usuario } = await supabase
      .from('usuarios')
      .select('stellar_public_key')
      .eq('id', usuarioId)
      .single()

    if (!usuario?.stellar_public_key) {
      return respuesta(404, { ok: false, code: 'ACCOUNT_NOT_FOUND', message: 'No encontramos la cuenta.' })
    }

    try {
      const estado = await leerEstadoContrato(usuario.stellar_public_key, red)
      return respuesta(200, { ok: true, ...estado })
    } catch (err) {
      log.error('Lectura del contrato fallida', {
        code: err instanceof LecturaError ? err.code : 'INTERNAL',
        detail: err?.message,
      })
      return respuesta(502, {
        ok: false,
        code: 'READ_FAILED',
        message: 'No pudimos leer tu saldo de la red. Intenta de nuevo.',
      })
    }
  }

  return async function handler(event, context) {
    if (event.httpMethod === 'OPTIONS') return { statusCode: 200, headers: CORS_HEADERS, body: '' }
    return withSession(conSesion)(event, context)
  }
}

export const handler = crearHandler()
