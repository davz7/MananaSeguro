import * as Sentry from '@sentry/node'
import {
  REDACTED,
  STELLAR_SEED_PATTERN,
  SENSITIVE_KEYS,
  SENSITIVE_QUERY_PARAMS,
  SENSITIVE_HEADER_PATTERNS,
  sanitizeString,
  isSecretKey,
  redactSensitiveUrlParams,
  redactStringValue,
  redactSensitiveData,
  isSensitiveHeaderName,
  redactRequestHeaders,
  redactBreadcrumbs,
  redactExceptionValue,
  redactExceptions,
} from '../../../shared/redaction.js'

export async function flushSentry(timeout = 2000) {
  try {
    if (typeof Sentry.flush === 'function') {
      await Sentry.flush(timeout)
    }
  } catch {
    // best-effort: el flush nunca debe romper el flujo
  }
}

export function withSentry(handler) {
  return async (event, context) => {
    try {
      return await handler(event, context)
    } catch (error) {
      Sentry.captureException(error)
      await flushSentry(2000)
      throw error
    }
  }
}

// Inicialización de Sentry para Node (backend)
if (process.env.SENTRY_DSN && !globalThis.__SENTRY_NODE_INITIALIZED__) {
  globalThis.__SENTRY_NODE_INITIALIZED__ = true
  Sentry.init({
    dsn: process.env.SENTRY_DSN,
    sendDefaultPii: false,
    beforeSend(event) {
      if (event.user) {
        event.user = {
          id: event.user.id ? redactSensitiveData(event.user.id) : undefined,
        }
      }

      if (event.request) {
        if (event.request.headers) {
          event.request.headers = redactRequestHeaders(event.request.headers)
        }
        if (event.request.url) {
          event.request.url = redactSensitiveUrlParams(event.request.url)
        }
        if (event.request.query_string) {
          event.request.query_string = redactSensitiveUrlParams(event.request.query_string)
        }
        if (event.request.cookies) {
          event.request.cookies = REDACTED
        }
        if (event.request.data) {
          event.request.data = redactSensitiveData(event.request.data)
        }
      }
      if (typeof event.message === 'string') {
        event.message = redactStringValue(event.message)
      }
      if (event.logentry && typeof event.logentry.message === 'string') {
        event.logentry.message = redactStringValue(event.logentry.message)
      }
      if (event.breadcrumbs) {
        event.breadcrumbs = redactBreadcrumbs(event.breadcrumbs)
      }
      if (event.exception) {
        event.exception = redactExceptions(event.exception)
      }
      if (event.contexts) {
        event.contexts = redactSensitiveData(event.contexts)
      }
      if (event.extra) {
        event.extra = redactSensitiveData(event.extra)
      }
      return event
    },
  })
}

export { Sentry }