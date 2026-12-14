// src/components/BannerSinConexion.jsx
//
// Aviso fijo mientras el navegador está sin red. Se apoya en los eventos
// online/offline; las peticiones además lo comprueban antes de salir
// (lib/api.js), así que un clic sin red da un error definido al instante.

import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { WifiOff } from 'lucide-react'

const estaOffline = () => typeof navigator !== 'undefined' && navigator.onLine === false

export function BannerSinConexion() {
  const { t } = useTranslation()
  const [offline, setOffline] = useState(estaOffline)

  useEffect(() => {
    const actualizar = () => setOffline(estaOffline())
    window.addEventListener('online', actualizar)
    window.addEventListener('offline', actualizar)
    return () => {
      window.removeEventListener('online', actualizar)
      window.removeEventListener('offline', actualizar)
    }
  }, [])

  if (!offline) return null

  return (
    <div
      // z-[60]: por encima de la barra de navegación (sticky z-50)
      className="fixed inset-x-0 top-0 z-[60] flex items-center justify-center gap-2 bg-red-600 px-4 py-2 text-center text-xs font-semibold text-white shadow-lg"
      role="status"
      aria-live="polite"
      data-estado-error="sinConexion"
    >
      <WifiOff size={14} aria-hidden="true" />
      {t('conexion.sinRed')}
    </div>
  )
}
