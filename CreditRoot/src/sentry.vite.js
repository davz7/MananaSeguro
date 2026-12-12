import * as Sentry from "@sentry/react";
import { REDACTED, STELLAR_SEED_PATTERN } from '../../netlify/functions/_lib/redaction.js';

const SENSITIVE_KEYS = [
  "password",
  "pass",
  "token",
  "accessToken",
  "refreshToken",
  "secret",
  "apiKey",
  "authorization",
  "cookie",
  "email",
  "phone",
  "telefono",
  "curp",
  "rfc",
  "ssn",
  "accountNumber",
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
  return value;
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
    const normalizedKey = key.toLowerCase();
    const isSensitive = SENSITIVE_KEYS.some((sensitive) =>
      normalizedKey.includes(sensitive.toLowerCase())
    );

    if (isSensitive) {
      sanitized[key] = "[REDACTED]";
    } else {
      sanitized[key] = redactSensitiveData(val, seen);
    }
  }

  return sanitized;
}

Sentry.init({
  dsn: import.meta.env.VITE_SENTRY_DSN,
  sendDefaultPii: false,
  beforeSend(event) {
    if (event.user) {
      event.user = {
        id: event.user.id ? redactSensitiveData(event.user.id) : undefined,
      };
    }

    if (event.request) {
      if (event.request.headers) {
        delete event.request.headers.Authorization;
        delete event.request.headers.authorization;
        delete event.request.headers.Cookie;
        delete event.request.headers.cookie;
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

    if (event.contexts) {
      const reactContext = event.contexts.react;
      event.contexts = redactSensitiveData(event.contexts);
      if (reactContext) {
        event.contexts.react = reactContext;
      }
    }
    if (event.extra) {
      event.extra = redactSensitiveData(event.extra);
    }

    return event;
  },
});