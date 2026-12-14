// src/components/VerificandoOperacion.jsx
//
// Panel que se muestra mientras una operación quedó con resultado incierto
// (se perdió la respuesta) y se está confirmando con la misma clave.

import { useTranslation } from 'react-i18next'
import { LoaderCircle } from 'lucide-react'

/**
 * @param {object} props
 * @param {string} props.mensaje        texto de qué se está verificando
 * @param {() => void} [props.onDetener]
 */
export function VerificandoOperacion({ mensaje, onDetener }) {
  const { t } = useTranslation()
  return (
    <div
      className="flex gap-3 rounded-xl border border-yellow-500/30 bg-yellow-500/10 px-4 py-3"
      role="status"
      aria-live="polite"
      data-estado-error="verificando"
    >
      <LoaderCircle size={20} className="shrink-0 mt-0.5 text-yellow-200 animate-spin" aria-hidden="true" />
      <div>
        <p className="text-sm font-semibold text-yellow-100">{t('verificacion.titulo')}</p>
        <p className="text-xs text-yellow-100/75 leading-relaxed mt-0.5">{mensaje}</p>
        {onDetener && (
          <button
            type="button"
            onClick={onDetener}
            className="mt-2 text-xs text-white/60 hover:text-white underline underline-offset-2 cursor-pointer"
          >
            {t('verificacion.detener')}
          </button>
        )}
      </div>
    </div>
  )
}
