// netlify/functions/reconciliar-ordenes.js
//
// Función programada (ver netlify.toml): resuelve las órdenes de depósito
// que quedaron en `creando` y que nadie volvió a consultar.
//
// El listado de órdenes y los reintentos del cliente ya resuelven la mayoría.
// Este barrido cubre el caso en que el usuario cerró la app justo después de
// la falla: sin él, una orden creada en Etherfuse podría quedar sin CLABE
// registrada hasta que llegue el webhook.
//
// Variables de entorno requeridas:
//   SUPABASE_URL, SUPABASE_SERVICE_KEY, ETHERFUSE_API_KEY, ETHERFUSE_ENV

import { createClient } from '@supabase/supabase-js'
import { createLogger } from './_lib/logger.js'
import { ORDEN_EN_CURSO_MS, resolverOrdenCreando } from './_lib/ordenesDeposito.js'

// Se resuelven en paralelo; cada consulta a Etherfuse tiene tiempo límite.
const LOTE = 5

export async function handler() {
  const log = createLogger('reconciliar-ordenes')

  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_KEY) {
    log.error('Variables de Supabase no configuradas')
    return { statusCode: 500, body: JSON.stringify({ ok: false }) }
  }

  const supabase = createClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_SERVICE_KEY,
    { auth: { persistSession: false } }
  )

  const limite = new Date(Date.now() - ORDEN_EN_CURSO_MS).toISOString()
  const { data: filas, error } = await supabase
    .from('ordenes')
    .select('order_id, usuario_id, status, monto_mxn, deposit_clabe, created_at, updated_at')
    .eq('status', 'creando')
    .lt('updated_at', limite)
    .order('updated_at', { ascending: true })
    .limit(LOTE)

  if (error) {
    log.error('No se pudieron leer las órdenes pendientes', { detail: error.message })
    return { statusCode: 500, body: JSON.stringify({ ok: false }) }
  }

  const resultados = await Promise.all(
    (filas ?? []).map((fila) => resolverOrdenCreando({ supabase, fila, log }))
  )

  const resumen = { revisadas: resultados.length, resueltas: 0, descartadas: 0, pendientes: 0 }
  for (const r of resultados) {
    if (r.resultado === 'resuelta') resumen.resueltas++
    else if (r.resultado === 'descartada') resumen.descartadas++
    else resumen.pendientes++
  }

  log.info('Barrido de órdenes pendientes', resumen)
  return { statusCode: 200, body: JSON.stringify({ ok: true, ...resumen }) }
}
