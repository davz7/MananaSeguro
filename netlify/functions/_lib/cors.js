// Cabeceras CORS compartidas por las funciones HTTP de Netlify.
//
// Comportamiento de `ALLOWED_ORIGINS` (lista separada por comas):
//   - No definida o vacía: devuelve `Access-Control-Allow-Origin: '*'`
//     (mismo comportamiento actual en producción hasta que se configure).
//   - Definida: refleja el header `Origin` de la petición únicamente si
//     coincide con alguno de los orígenes permitidos y añade `Vary: Origin`.
//     Si el origen no está en la lista (o no viene en la petición), no se
//     incluye `Access-Control-Allow-Origin`.

function parseAllowedOrigins(raw) {
  if (typeof raw !== 'string') return null
  const origins = raw
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean)
  return origins.length > 0 ? origins : null
}

function extractOrigin(event) {
  const headers = event?.headers
  if (!headers || typeof headers !== 'object') return undefined
  if (typeof headers.origin === 'string') return headers.origin.trim()
  if (typeof headers.Origin === 'string') return headers.Origin.trim()
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === 'origin' && typeof value === 'string') {
      return value.trim()
    }
  }
  return undefined
}

/**
 * Construye las cabeceras de respuesta (incluyendo CORS) para una petición.
 *
 * @param {{ headers?: Record<string, string> } | undefined} event
 * @param {{ methods?: string, headers?: string, contentType?: string }} [options]
 * @returns {Record<string, string>}
 */
export function corsHeaders(event, { methods, headers, contentType = 'application/json' } = {}) {
  const result = {}

  if (contentType) {
    result['Content-Type'] = contentType
  }

  const allowedOrigins = parseAllowedOrigins(process.env.ALLOWED_ORIGINS)
  if (!allowedOrigins) {
    result['Access-Control-Allow-Origin'] = '*'
  } else {
    const requestOrigin = extractOrigin(event)
    if (requestOrigin && allowedOrigins.includes(requestOrigin)) {
      result['Access-Control-Allow-Origin'] = requestOrigin
    }
    result['Vary'] = 'Origin'
  }

  if (methods) {
    result['Access-Control-Allow-Methods'] = methods
  }

  if (headers) {
    result['Access-Control-Allow-Headers'] = headers
  }

  return result
}
