// src/components/EstadoError.jsx
//
// Estado de error de una petición, con un aspecto distinto para cada falla
// de red: sin conexión, tiempo agotado y error del servidor. Los errores de
// negocio ("monto mínimo", "KYC pendiente"…) se muestran como mensaje simple.
//
// El atributo data-estado-error permite a QA identificar el estado en
// pantalla (sinConexion | tiempoAgotado | servidor | negocio).

import { useTranslation } from 'react-i18next'
import { Clock, RefreshCw, ServerCrash, TriangleAlert, WifiOff } from 'lucide-react'
import { mensajeDeError, tipoDeFalla } from '../lib/errores'

const ICONO = {
  sinConexion: WifiOff,
  tiempoAgotado: Clock,
  servidor: ServerCrash,
}

/**
 * @param {object} props
 * @param {unknown} props.error
 * @param {() => void} [props.onReintentar]
 * @param {boolean} [props.reintentando]
 * @param {string} [props.mensajeNegocio]  texto propio para errores que no son de red
 * @param {string} [props.className]
 */
export function EstadoError({ error, onReintentar, reintentando = false, mensajeNegocio, className = '' }) {
  const { t } = useTranslation()
  if (!error) return null

  const tipo = tipoDeFalla(error)
  const Icono = ICONO[tipo] ?? TriangleAlert
  const requestId = error?.requestId

  const boton = onReintentar && (
    <button
      type="button"
      onClick={onReintentar}
      disabled={reintentando}
      className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-semibold text-white/80 hover:bg-white/10 disabled:opacity-60 cursor-pointer"
    >
      <RefreshCw size={13} className={reintentando ? 'animate-spin' : ''} aria-hidden="true" />
      {reintentando ? t('estadoError.reintentando') : t('estadoError.reintentar')}
    </button>
  )

  const id = requestId && (
    <span className="block text-white/30 text-[11px] mt-1">{t('estadoError.idSoporte')}: {requestId}</span>
  )

  if (!tipo) {
    const texto = mensajeNegocio ?? mensajeDeError(error, t)
    if (!texto) return null
    return (
      <div
        className={`bg-red-500/8 border border-dashed border-red-400/40 text-red-400 text-sm px-4 py-3 rounded-xl ${className}`}
        role="alert"
        data-estado-error="negocio"
      >
        <TriangleAlert size={15} className="inline shrink-0 mr-1" aria-hidden="true" />
        {texto}
        {id}
        {boton}
      </div>
    )
  }

  return (
    <div
      className={`flex gap-3 rounded-xl border border-red-400/30 bg-red-500/8 px-4 py-3 ${className}`}
      role="alert"
      data-estado-error={tipo}
    >
      <Icono size={20} className="shrink-0 mt-0.5 text-red-300" aria-hidden="true" />
      <div className="text-left">
        <p className="text-sm font-semibold text-red-200">{t(`estadoError.${tipo}.titulo`)}</p>
        <p className="text-xs text-red-200/75 leading-relaxed mt-0.5">{t(`estadoError.${tipo}.descripcion`)}</p>
        {id}
        {boton}
      </div>
    </div>
  )
}
