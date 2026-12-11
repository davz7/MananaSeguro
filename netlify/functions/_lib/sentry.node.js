import * as Sentry from "@sentry/node";

const SENSITIVE_KEYS = [
  "password",
  "pass",
  "token",
  "accesstoken",
  "refreshtoken",
  "secret",
  "apikey",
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
];

function redactSensitiveData(value, seen = new WeakSet()) {
  if (value === null || value === undefined) {
    return value;
  }

  if (typeof value === "string") {
    if (/^Bearer\s+/i.test(value)) {
      return "Bearer [REDACTED]";
    }
    if (/^[A-Za-z0-9-_]+\.[A-Za-z0-9-_]+\.[A-Za-z0-9-_]+$/.test(value)) {
      return "[REDACTED_JWT]";
    }
    return value;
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
      await Sentry.flush(2000);
      throw error;
    }
  };
}

export { Sentry };