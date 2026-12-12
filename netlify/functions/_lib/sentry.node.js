import * as Sentry from "@sentry/node";
import { REDACTED, STELLAR_SEED_PATTERN } from './redaction.js';

const SENSITIVE_KEYS = [
  "key",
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
];

// Parámetros de query string que se consideran sensibles (comparación case-insensitive)
const SENSITIVE_QUERY_PARAMS = new Set([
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
]);

// Substrings de nombre de header que hacen que el header se elimine del evento
const SENSITIVE_HEADER_PATTERNS = [
  "authorization",
  "cookie",
  "token",
  "secret",
  "api-key",
  "apikey",
  "key",
  "auth",
];

function redactSensitiveUrlParams(value) {
  if (typeof value !== "string") {
    return value;
  }
  return value.replace(/(^|[?&])([^=&\s/?#]+)=([^&\s]*)/g, (match, prefix, name) => {
    if (SENSITIVE_QUERY_PARAMS.has(name.toLowerCase())) {
      return prefix + name + "=[REDACTED]";
    }
    return match;
  });
}

function redactStringValue(value) {
  if (typeof value !== "string") {
    return value;
  }
  if (STELLAR_SEED_PATTERN.test(value)) {
    return REDACTED;
  }
  if (/^Bearer\s+/i.test(value)) {
    return "Bearer [REDACTED]";
  }
  if (/^[A-Za-z0-9-_]+\.[A-Za-z0-9-_]+\.[A-Za-z0-9-_]+$/.test(value)) {
    return "[REDACTED_JWT]";
  }
  return redactSensitiveUrlParams(value);
}

function redactSensitiveData(value, seen = new WeakSet()) {
  if (value === null || value === undefined) {
    return value;
  }

  if (typeof value === "string") {
    return redactStringValue(value);
  }

  if (typeof value !== "object") {
    return value;
  }

  if (seen.has(value)) {
    return "[CIRCULAR]";
  }
  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((item) => redactSensitiveData(item, seen));
  }

  const sanitized = {};
  for (const [key, val] of Object.entries(value)) {
    const isSensitive = SENSITIVE_KEYS.some((sensitive) =>
      key.toLowerCase().includes(sensitive)
    );
    sanitized[key] = isSensitive ? "[REDACTED]" : redactSensitiveData(val, seen);
  }

  return sanitized;
}

function isSensitiveHeaderName(name) {
  if (typeof name !== "string") {
    return false;
  }
  const lower = name.toLowerCase();
  return SENSITIVE_HEADER_PATTERNS.some((pattern) => lower.includes(pattern));
}

function redactRequestHeaders(headers) {
  if (!headers) {
    return headers;
  }
  if (Array.isArray(headers)) {
    return headers.filter(
      (header) => header && typeof header === "object" && !isSensitiveHeaderName(header.name)
    );
  }
  if (typeof headers !== "object") {
    return headers;
  }
  const result = {};
  for (const [name, value] of Object.entries(headers)) {
    if (!isSensitiveHeaderName(name)) {
      result[name] = value;
    }
  }
  return result;
}

function extractBreadcrumbList(breadcrumbs) {
  if (Array.isArray(breadcrumbs)) {
    return breadcrumbs;
  }
  if (breadcrumbs && typeof breadcrumbs === "object") {
    if (Array.isArray(breadcrumbs.values)) {
      return breadcrumbs.values;
    }
    if (Array.isArray(breadcrumbs.items)) {
      return breadcrumbs.items;
    }
  }
  return [];
}

function redactBreadcrumbs(breadcrumbs) {
  if (!breadcrumbs) {
    return breadcrumbs;
  }
  return extractBreadcrumbList(breadcrumbs).map((breadcrumb) => {
    if (!breadcrumb || typeof breadcrumb !== "object") {
      return breadcrumb;
    }
    if (typeof breadcrumb.message === "string") {
      breadcrumb.message = redactStringValue(breadcrumb.message);
    }
    if (breadcrumb.data !== undefined && breadcrumb.data !== null) {
      breadcrumb.data = redactSensitiveData(breadcrumb.data);
    }
    return breadcrumb;
  });
}

function redactExceptionValue(entry) {
  if (!entry || typeof entry !== "object") {
    return entry;
  }
  if (typeof entry.value === "string") {
    entry.value = redactStringValue(entry.value);
  } else if (entry.value !== null && typeof entry.value === "object") {
    entry.value = redactSensitiveData(entry.value);
  }
  if (Array.isArray(entry.stacktrace)) {
    // Compatibilidad con el formato legacy: stacktrace como array de frames
    entry.stacktrace = entry.stacktrace.map((frame) => redactSensitiveData(frame));
  } else if (entry.stacktrace && typeof entry.stacktrace === "object") {
    // Formato de @sentry/core v11: stacktrace es un objeto { frames?: StackFrame[] }
    if (Array.isArray(entry.stacktrace.frames)) {
      entry.stacktrace.frames = entry.stacktrace.frames.map((frame) => redactSensitiveData(frame));
    }
  }
  return entry;
}

function redactExceptions(exception) {
  if (!exception || typeof exception !== "object") {
    return exception;
  }
  if (Array.isArray(exception)) {
    return exception.map((entry) => redactExceptionValue(entry));
  }
  if (Array.isArray(exception.values)) {
    return {
      ...exception,
      values: exception.values.map((entry) => redactExceptionValue(entry)),
    };
  }
  return exception;
}

export async function flushSentry(timeout = 2000) {
  try {
    if (typeof Sentry.flush === "function") {
      await Sentry.flush(timeout);
    }
  } catch {
    // best-effort: el flush nunca debe romper el flujo
  }
}

if (process.env.SENTRY_DSN && !globalThis.__SENTRY_NODE_INITIALIZED__) {
  globalThis.__SENTRY_NODE_INITIALIZED__ = true;
  Sentry.init({
    dsn: process.env.SENTRY_DSN,
    sendDefaultPii: false,
    beforeSend(event) {
      if (event.user) {
        event.user = {
          id: event.user.id ? redactSensitiveData(event.user.id) : undefined,
        };
      }

      if (event.request) {
        if (event.request.headers) {
          event.request.headers = redactRequestHeaders(event.request.headers);
        }
        if (event.request.url) {
          event.request.url = redactSensitiveUrlParams(event.request.url);
        }
        if (event.request.query_string) {
          event.request.query_string = redactSensitiveUrlParams(event.request.query_string);
        }
        if (event.request.cookies) {
          event.request.cookies = "[REDACTED]";
        }
        if (event.request.data) {
          event.request.data = redactSensitiveData(event.request.data);
        }
      }
      if (typeof event.message === "string") {
        event.message = redactStringValue(event.message);
      }
      if (event.logentry && typeof event.logentry.message === "string") {
        event.logentry.message = redactStringValue(event.logentry.message);
      }
      if (event.breadcrumbs) {
        event.breadcrumbs = redactBreadcrumbs(event.breadcrumbs);
      }
      if (event.exception) {
        event.exception = redactExceptions(event.exception);
      }
      if (event.contexts) {
        event.contexts = redactSensitiveData(event.contexts);
      }
      if (event.extra) {
        event.extra = redactSensitiveData(event.extra);
      }
      return event;
    },
  });
}

export function withSentry(handler) {
  return async (event, context) => {
    try {
      return await handler(event, context);
    } catch (error) {
      Sentry.captureException(error);
      await flushSentry(2000);
      throw error;
    }
  };
}

export { Sentry };
