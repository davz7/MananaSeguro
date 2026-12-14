// src/hooks/useOperacionIdempotente.js
//
// Envía una operación que NO debe duplicarse (crear un depósito, pedir un
// préstamo) y maneja las fallas de red sin dejar operaciones huérfanas.
//
// Cada intento lleva una idempotencyKey que se guarda en localStorage antes
// de enviarse. Según el resultado:
//
//   éxito                → se borra la clave
//   rechazo definitivo   → se borra la clave (no se aplicó; el siguiente
//                          intento puede usar una nueva)
//   resultado incierto   → (tiempo agotado, sin conexión con la petición ya
//                          enviada, operación pendiente) se VERIFICA: se
//                          repite la misma petición con la MISMA clave cada
//                          pocos segundos. El backend la reconoce y responde
//                          el resultado real sin ejecutarla dos veces.
//
// La clave sobrevive a recargar la página: si el usuario vuelve con una
// verificación a medias, se retoma sola.

import { useCallback, useEffect, useRef, useState } from 'react'
import { nuevaIdempotencyKey } from '../lib/endpoints'
import { esResultadoIncierto } from '../lib/errores'

const PREFIJO = 'ms_operacion:'

function leerPendiente(clave) {
  try {
    return JSON.parse(localStorage.getItem(PREFIJO + clave) || 'null')
  } catch {
    return null
  }
}

function escribirPendiente(clave, pendiente) {
  try {
    if (pendiente) localStorage.setItem(PREFIJO + clave, JSON.stringify(pendiente))
    else localStorage.removeItem(PREFIJO + clave)
  } catch { /* storage no disponible */ }
}

const mismosDatosPorDefecto = (a, b) => JSON.stringify(a) === JSON.stringify(b)

/**
 * @param {object} opciones
 * @param {string} opciones.clave  nombre de la operación (separa el storage)
 * @param {(datos: any, idempotencyKey: string) => Promise<any>} opciones.ejecutar
 * @param {(a: any, b: any) => boolean} [opciones.mismosDatos]
 * @param {(respuesta: any, datos: any) => void} [opciones.alCompletar]
 *   se llama con la respuesta exitosa, también si llega en una verificación
 * @param {number} [opciones.intervaloMs]        espera entre verificaciones
 * @param {number} [opciones.maxVerificacionMs]  tras esto se deja de verificar solo
 */
export function useOperacionIdempotente({
  clave,
  ejecutar,
  mismosDatos = mismosDatosPorDefecto,
  alCompletar,
  intervaloMs = 4_000,
  maxVerificacionMs = 120_000,
}) {
  const [pendiente, setPendiente] = useState(() => leerPendiente(clave))
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState(null)
  const [resultado, setResultado] = useState(null)
  const [ciclo, setCiclo] = useState(0)

  const ejecutarRef = useRef(ejecutar)
  const alCompletarRef = useRef(alCompletar)
  useEffect(() => {
    ejecutarRef.current = ejecutar
    alCompletarRef.current = alCompletar
  })

  const montado = useRef(true)
  useEffect(() => {
    montado.current = true
    return () => { montado.current = false }
  }, [])

  const guardar = useCallback((p) => {
    escribirPendiente(clave, p)
    if (montado.current) setPendiente(p)
  }, [clave])

  const correr = useCallback(async (p) => {
    escribirPendiente(clave, p) // antes de enviar: la clave nunca se pierde
    setEnviando(true)
    setError(null)
    try {
      const respuesta = await ejecutarRef.current(p.datos, p.key)
      guardar(null)
      if (montado.current) {
        setResultado({ datos: p.datos, respuesta })
        alCompletarRef.current?.(respuesta, p.datos)
      }
      return respuesta
    } catch (err) {
      if (esResultadoIncierto(err)) {
        const desde = p.verificandoDesde ?? Date.now()
        if (Date.now() - desde >= maxVerificacionMs) {
          // Se deja de verificar solo, pero la clave se conserva: reintentar
          // los mismos datos sigue siendo seguro.
          guardar({ ...p, verificandoDesde: null })
          if (montado.current) setError(err)
        } else {
          guardar({ ...p, verificandoDesde: desde })
          if (montado.current) setCiclo((c) => c + 1)
        }
      } else {
        guardar(null)
        if (montado.current) setError(err)
      }
      return null
    } finally {
      if (montado.current) setEnviando(false)
    }
  }, [clave, guardar, maxVerificacionMs])

  /** Envía la operación. Con los mismos datos que un intento pendiente, reusa su clave. */
  const enviar = useCallback((datos) => {
    const reusar = pendiente && mismosDatos(pendiente.datos, datos)
    const p = reusar
      ? { ...pendiente, verificandoDesde: null }
      : { key: nuevaIdempotencyKey(), datos, verificandoDesde: null }
    setResultado(null)
    return correr(p)
  }, [pendiente, mismosDatos, correr])

  /** Reintenta el intento pendiente con su misma clave. */
  const reintentar = useCallback(() => {
    if (!pendiente) return Promise.resolve(null)
    return correr({ ...pendiente, verificandoDesde: null })
  }, [pendiente, correr])

  /** Deja de verificar sola, pero CONSERVA la clave: reintentar sigue siendo seguro. */
  const detener = useCallback(() => {
    if (pendiente) guardar({ ...pendiente, verificandoDesde: null })
  }, [pendiente, guardar])

  /** Olvida el intento (p. ej. "nuevo depósito" después de uno exitoso). */
  const descartar = useCallback(() => {
    guardar(null)
    setError(null)
  }, [guardar])

  const limpiarError = useCallback(() => setError(null), [])

  // Verificación automática mientras el resultado sea incierto.
  const verificando = Boolean(pendiente?.verificandoDesde)
  useEffect(() => {
    if (!verificando || enviando) return undefined
    const id = setTimeout(() => { correr(pendiente) }, intervaloMs)
    return () => clearTimeout(id)
    // `ciclo` fuerza una nueva espera tras cada intento incierto.
  }, [verificando, enviando, ciclo, pendiente, correr, intervaloMs])

  return {
    enviar,
    reintentar,
    detener,
    descartar,
    limpiarError,
    enviando,
    verificando,
    /** Datos del intento que quedó sin confirmar (si hay). */
    pendiente: pendiente?.datos ?? null,
    error,
    resultado,
  }
}
