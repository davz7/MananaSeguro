// netlify/functions/order-status.js
// Consulta el estado de órdenes en Supabase
// Soporta dos modos:
//   ?orderId=xxx  → estado de una orden específica (polling del DepositFlow)
//   sin parámetro → todas las órdenes del usuario autenticado (dashboard)
//
// La identidad sale del token de sesión. El parámetro usuarioId fue
// eliminado. La consulta por orderId también filtra por usuario: antes
// cualquiera con un orderId veía monto y CLABE de la orden de otro.

import { createClient } from '@supabase/supabase-js'
import { createLogger, errorBody } from './_lib/logger.js'
import { withSession } from './_lib/session.js'
import { nuncaExistioEnEtherfuse, resolverOrdenCreando, ORDEN_EN_CURSO_MS } from './_lib/ordenesDeposito.js'

const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
}

// Cuántas órdenes `creando` se intentan resolver por petición. Se consultan
// en paralelo y cada consulta a Etherfuse tiene su propio tiempo límite,
// así que la respuesta sigue cabiendo en el límite de Netlify.
const MAX_RESOLVER_POR_PETICION = 3

function listaParaResolver(filas) {
  const limite = Date.now() - ORDEN_EN_CURSO_MS
  return filas
    .filter((f) => f.status === 'creando' && Date.parse(f.updated_at ?? f.created_at ?? '') < limite)
    .slice(0, MAX_RESOLVER_POR_PETICION)
}

/** Resuelve en el sitio las órdenes `creando` que ya se pueden resolver. */
async function resolverPendientes(supabase, filas, log) {
  const pendientes = listaParaResolver(filas)
  if (pendientes.length === 0) return filas
  const resueltas = await Promise.all(
    pendientes.map((fila) => resolverOrdenCreando({ supabase, fila, log }))
  )
  const porId = new Map(resueltas.map((r) => [r.fila.order_id, r.fila]))
  return filas.map((f) => porId.get(f.order_id) ?? f)
}

async function handlerConSesion(event, usuarioId) {
  const log = createLogger('order-status')

  if (event.httpMethod !== 'GET') {
    return { statusCode: 405, headers: CORS_HEADERS, body: errorBody(log, 'Método no permitido') }
  }

  const { orderId } = event.queryStringParameters || {}

  const supabase = createClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_SERVICE_KEY,
    { auth: { persistSession: false } }
  )

  //  Modo 1: consulta por orderId 
  if (orderId) {
    log.info('Consulta por orderId', { orderId })
    const { data, error } = await supabase
      .from('ordenes')
      .select('order_id, status, monto_mxn, deposit_clabe, created_at, updated_at')
      .eq('order_id', orderId)
      // Filtro de propiedad: sin él, cualquier sesión válida podría
      // consultar la orden de otro usuario conociendo su orderId.
      .eq('usuario_id', usuarioId)
      .single()

    if (error || !data) {
      return {
        statusCode: 404,
        headers: CORS_HEADERS,
        body: errorBody(log, 'Orden no encontrada'),
      }
    }

    const [orden] = await resolverPendientes(supabase, [data], log)

    return {
      statusCode: 200,
      headers: CORS_HEADERS,
      body: JSON.stringify({
        orderId: orden.order_id,
        status: orden.status,
        montoMxn: orden.monto_mxn,
        depositClabe: orden.deposit_clabe ?? null,
        updatedAt: orden.updated_at,
      }),
    }
  }

  //  Modo 2: consulta por usuarioId 
  log.info('Consulta por usuarioId', { usuarioId })
  const { data, error } = await supabase
    .from('ordenes')
    .select('order_id, status, monto_mxn, deposit_clabe, created_at, updated_at')
    .eq('usuario_id', usuarioId)
    .order('created_at', { ascending: false })

  if (error) {
    log.error('Error consultando órdenes', { usuarioId, detail: error.message })
    return {
      statusCode: 500,
      headers: CORS_HEADERS,
      body: errorBody(log, error.message),
    }
  }

  // Las `creando` viejas se resuelven aquí mismo; las que nunca existieron
  // en Etherfuse (fallidas sin CLABE) no se muestran: no hay nada que pagar.
  const filas = (await resolverPendientes(supabase, data ?? [], log))
    .filter((o) => !nuncaExistioEnEtherfuse(o))

  // Calcular totales
  const completadas = filas.filter(o => o.status === 'completed')
  const totalMxn = completadas.reduce((sum, o) => sum + Number(o.monto_mxn), 0)

  return {
    statusCode: 200,
    headers: CORS_HEADERS,
    body: JSON.stringify({
      ordenes: filas,
      totalMxn,
      totalCompletadas: completadas.length,
    }),
  }
}

export async function handler(event, context) {
  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 200, headers: CORS_HEADERS, body: '' }
  }
  return withSession(handlerConSesion)(event, context)
}