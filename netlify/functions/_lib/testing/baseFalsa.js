/**
 * Base de datos en memoria para pruebas, sobre el mock encadenable de
 * Supabase (supabaseMock.js).
 *
 * A diferencia de un resolver fijo, aquí los insert y update modifican
 * filas de verdad, así que una prueba puede afirmar sobre el estado final
 * de la tabla: justo lo que interesa para demostrar que no quedan órdenes
 * huérfanas.
 *
 * Limitación: cada consulta se identifica por las llamadas desde el último
 * `from`, así que las consultas no deben construirse en paralelo.
 */
import { crearSupabaseMock } from './supabaseMock.js'

/**
 * @param {object} opciones
 * @param {Record<string, object[]>} [opciones.tablas]  filas iniciales por tabla
 * @param {Record<string, string>} [opciones.llavePorTabla]  columna única por tabla
 */
export function crearBaseFalsa({ tablas = {}, llavePorTabla = {} } = {}) {
  const datos = Object.fromEntries(
    Object.entries(tablas).map(([t, filas]) => [t, filas.map((f) => ({ ...f }))])
  )
  // Fallos a inyectar: { 'ordenes.insert': {code, message}, ... }
  const fallos = {}

  function consultaActual(llamadas) {
    const inicio = llamadas.map((c) => c.metodo).lastIndexOf('from')
    return llamadas.slice(inicio)
  }

  function coincide(fila, consulta) {
    return consulta.every((c) => {
      if (c.metodo === 'eq') return fila[c.args[0]] === c.args[1]
      if (c.metodo === 'lt') return String(fila[c.args[0]] ?? '') < String(c.args[1])
      return true
    })
  }

  function resolver(llamadas) {
    const consulta = consultaActual(llamadas)
    const tabla = consulta[0].args[0]
    const filas = (datos[tabla] ??= [])
    const metodos = consulta.map((c) => c.metodo)
    const ahora = new Date().toISOString()

    const insert = consulta.find((c) => c.metodo === 'insert')
    if (insert) {
      if (fallos[`${tabla}.insert`]) return { data: null, error: fallos[`${tabla}.insert`] }
      const nueva = insert.args[0]
      const llave = llavePorTabla[tabla]
      if (llave && filas.some((f) => f[llave] === nueva[llave])) {
        return { data: null, error: { code: '23505', message: 'duplicate key' } }
      }
      filas.push({ created_at: ahora, updated_at: ahora, ...nueva })
      return { data: null, error: null }
    }

    const update = consulta.find((c) => c.metodo === 'update')
    if (update) {
      if (fallos[`${tabla}.update`]) return { data: null, error: fallos[`${tabla}.update`] }
      for (const fila of filas.filter((f) => coincide(f, consulta))) {
        Object.assign(fila, update.args[0])
      }
      return { data: null, error: null }
    }

    // select
    const seleccion = consulta.find((c) => c.metodo === 'select')
    if (seleccion?.args?.[1]?.head) {
      return { data: null, count: filas.filter((f) => coincide(f, consulta)).length, error: null }
    }
    const encontradas = filas.filter((f) => coincide(f, consulta)).map((f) => ({ ...f }))
    if (metodos.includes('single') || metodos.includes('maybeSingle')) {
      return { data: encontradas[0] ?? null, error: null }
    }
    return { data: encontradas, error: null }
  }

  const mock = crearSupabaseMock(resolver)
  return {
    cliente: mock.cliente,
    llamadas: mock.llamadas,
    datos,
    fallos,
    /** Fila de una tabla buscando por columna. */
    fila: (tabla, columna, valor) => (datos[tabla] ?? []).find((f) => f[columna] === valor),
  }
}
