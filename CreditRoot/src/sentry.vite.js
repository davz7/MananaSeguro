import * as Sentry from '@sentry/react'
import {
  REDACTED,
  STELLAR_SEED_PATTERN,
  SENSITIVE_KEYS,
  redactSensitiveUrlParams,
  redactStringValue,
  redactSensitiveData,
  redactRequestHeaders,
  redactBreadcrumbs,
  redactExceptions,
} from '../../netlify/functions/_lib/redaction.js'

Sentry.init({
  dsn: import.meta.env.VITE_SENTRY_DSN,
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
      const reactContext = event.contexts.react
      event.contexts = redactSensitiveData(event.contexts)
      if (reactContext) {
        event.contexts.react = reactContext
      }
    }
    if (event.extra) {
      event.extra = redactSensitiveData(event.extra)
    }

    return event
  },
})