// Reglas de redacción compartidas por el backend (netlify/functions) y
// el frontend (CreditRoot). Este módulo no debe importar dependencias de
// Node (p. ej. 'crypto'): debe ser portable a ambos entornos.

export const REDACTED = '[REDACTED]'

// Campos que contienen material criptográfico o credenciales.
// Misma regla que SECRET_KEY_PATTERN en el logger.
export const SECRET_KEY_PATTERN =
  /(seed|secret|private|passw|passphrase|mnemonic|credential|authorization|bearer|signature|datakey|data_key|ciphertext|plaintext|token|xdr)/i

// Semilla secreta de Stellar: 56 caracteres base32, "S" seguida de A-D.
export const STELLAR_SEED_PATTERN = /\bS[A-D][A-Z2-7]{54}\b/

// Claves sensibles para filtrado de objetos (case-insensitive substring match)
export const SENSITIVE_KEYS = [
  "password",
  "pass",
  "token",
  "accesstoken",
  "refreshtoken",
  "secret",
  "apikey",
  "api_key",
  "api-key",
  "access_token",
  "refresh_token",
  "private_key",
  "access_key",
  "client_secret",
  "authorization",
  "cookie",
  "email",
  "phone",
  "telefono",
  "curp",
  "rfc",
  "ssn",
  "accountnumber",
  "cuenta",
  "clabe",
  "balance",
  "saldo",
  "amount",
  "monto",
  "seed",
  "mnemonic",
  "passphrase",
  "signature",
  "xdr",
  "datakey",
  "data_key",
  "ciphertext",
  "plaintext",
  "credential",
  "private",
]

// Parámetros de query string que se consideran sensibles (comparación case-insensitive)
export const SENSITIVE_QUERY_PARAMS = new Set([
  "token",
  "access_token",
  "refresh_token",
  "api_key",
  "apikey",
  "key",
  "secret",
  "password",
  "passwd",
  "auth",
  "session",
  "jwt",
  "code",
])

// Substrings de nombre de header que hacen que el header se elimine del evento
export const SENSITIVE_HEADER_PATTERNS = [
  "authorization",
  "cookie",
  "token",
  "secret",
  "api-key",
  "apikey",
  "key",
  "auth",
]

/**
 * Sanea una cadena suelta: si contiene una semilla con forma válida,
 * se descarta entera (misma regla que sanitizeString en logger.js).
 */
export function sanitizeString(value) {
  return STELLAR_SEED_PATTERN.test(value) ? REDACTED : value
}

/**
 * Indica si una clave (nombre de campo) contiene material
 * criptográfico o credenciales.
 */
export function isSecretKey(key) {
  return SECRET_KEY_PATTERN.test(key)
}

/**
 * Redacta parámetros sensibles en URLs y query strings.
 */
export function redactSensitiveUrlParams(value) {
  if (typeof value !== 'string') {
    return value
  }
  return value.replace(/(^|[?&])([^=&\s/?#]+)=([^&\s]*)/g, (match, prefix, name) => {
    if (SENSITIVE_QUERY_PARAMS.has(name.toLowerCase())) {
      return prefix + name + '=[REDACTED]'
    }
    return match
  })
}

/**
 * Redacta un valor string individual (semillas, Bearer tokens, JWTs, URLs).
 */
export function redactStringValue(value) {
  if (typeof value !== 'string') {
    return value
  }
  if (STELLAR_SEED_PATTERN.test(value)) {
    return REDACTED
  }
  if (/^Bearer\s+/i.test(value)) {
    return 'Bearer [REDACTED]'
  }
  const withRedactedJwts = value.replace(
    /(^|[^A-Za-z0-9_-])(eyJ[A-Za-z0-9_-]{7,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,})(?=$|[^A-Za-z0-9_-])/g,
    (_, prefix) => prefix + '[REDACTED_JWT]',
  )
  return redactSensitiveUrlParams(withRedactedJwts)
}

/**
 * Redacta datos sensibles recursivamente en objetos/arrays.
 */
export function redactSensitiveData(value, seen = new WeakSet()) {
  if (value === null || value === undefined) {
    return value
  }

  if (typeof value === 'string') {
    return redactStringValue(value)
  }

  if (typeof value !== 'object') {
    return value
  }

  if (seen.has(value)) {
    return '[CIRCULAR]'
  }
  seen.add(value)

  if (Array.isArray(value)) {
    return value.map((item) => redactSensitiveData(item, seen))
  }

  const sanitized = {}
  for (const [key, val] of Object.entries(value)) {
    const normalizedKey = key.toLowerCase()
    const isSensitive = SENSITIVE_KEYS.some((sensitive) =>
      normalizedKey.includes(sensitive.toLowerCase())
    )
    sanitized[key] = isSensitive ? REDACTED : redactSensitiveData(val, seen)
  }

  return sanitized
}

/**
 * Verifica si un nombre de header es sensible (por patrón).
 */
export function isSensitiveHeaderName(name) {
  if (typeof name !== 'string') {
    return false
  }
  const lower = name.toLowerCase()
  return SENSITIVE_HEADER_PATTERNS.some((pattern) => lower.includes(pattern))
}

/**
 * Filtra headers sensibles (soporta array de objetos {name, value} o objeto plano).
 */
export function redactRequestHeaders(headers) {
  if (!headers) {
    return headers
  }
  if (Array.isArray(headers)) {
    return headers.filter(
      (header) => header && typeof header === 'object' && !isSensitiveHeaderName(header.name)
    )
  }
  if (typeof headers !== 'object') {
    return headers
  }
  const result = {}
  for (const [name, value] of Object.entries(headers)) {
    if (!isSensitiveHeaderName(name)) {
      result[name] = value
    }
  }
  return result
}

/**
 * Extrae la lista de breadcrumbs desde diferentes formatos.
 */
function extractBreadcrumbList(breadcrumbs) {
  if (Array.isArray(breadcrumbs)) {
    return breadcrumbs
  }
  if (breadcrumbs && typeof breadcrumbs === 'object') {
    if (Array.isArray(breadcrumbs.values)) {
      return breadcrumbs.values
    }
    if (Array.isArray(breadcrumbs.items)) {
      return breadcrumbs.items
    }
  }
  return []
}

/**
 * Redacta breadcrumbs (message + data).
 */
export function redactBreadcrumbs(breadcrumbs) {
  if (!breadcrumbs) {
    return breadcrumbs
  }
  return extractBreadcrumbList(breadcrumbs).map((breadcrumb) => {
    if (!breadcrumb || typeof breadcrumb !== 'object') {
      return breadcrumb
    }
    if (typeof breadcrumb.message === 'string') {
      breadcrumb.message = redactStringValue(breadcrumb.message)
    }
    if (breadcrumb.data !== undefined && breadcrumb.data !== null) {
      breadcrumb.data = redactSensitiveData(breadcrumb.data)
    }
    return breadcrumb
  })
}

/**
 * Redacta un valor de excepción (value + stacktrace.frames con vars).
 */
export function redactExceptionValue(entry) {
  if (!entry || typeof entry !== 'object') {
    return entry
  }
  if (typeof entry.value === 'string') {
    entry.value = redactStringValue(entry.value)
  } else if (entry.value !== null && typeof entry.value === 'object') {
    entry.value = redactSensitiveData(entry.value)
  }
  if (Array.isArray(entry.stacktrace)) {
    // Compatibilidad con formato legacy: stacktrace como array de frames
    entry.stacktrace = entry.stacktrace.map((frame) => redactSensitiveData(frame))
  } else if (entry.stacktrace && typeof entry.stacktrace === 'object') {
    // Formato @sentry/core v11: stacktrace es objeto { frames?: StackFrame[] }
    if (Array.isArray(entry.stacktrace.frames)) {
      entry.stacktrace.frames = entry.stacktrace.frames.map((frame) =>
        redactSensitiveData(frame)
      )
    }
  }
  return entry
}

/**
 * Redacta excepciones (array o objeto con values).
 */
export function redactExceptions(exception) {
  if (!exception || typeof exception !== 'object') {
    return exception
  }
  if (Array.isArray(exception)) {
    return exception.map((entry) => redactExceptionValue(entry))
  }
  if (Array.isArray(exception.values)) {
    return {
      ...exception,
      values: exception.values.map((entry) => redactExceptionValue(entry)),
    }
  }
  return exception
}