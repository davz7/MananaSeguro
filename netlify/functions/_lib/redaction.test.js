import { describe, it, expect } from 'vitest'
import { randomBytes } from 'node:crypto'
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

// Helper para generar una semilla de prueba con forma válida (nunca real)
export function makeTestSeed() {
  // S + [A-D] + 54 caracteres base32
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  let seed = 'S' + 'ABCD'[Math.floor(Math.random() * 4)]
  for (let i = 0; i < 54; i++) {
    seed += alphabet[Math.floor(Math.random() * alphabet.length)]
  }
  return seed
}

// Helper para generar un JWT falso en tiempo de ejecución (evita gitleaks)
// Une 3 partes con '.'; cada parte por separado no coincide con el patrón JWT
export function makeTestJwt() {
  const part1 = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url')
  const part2 = randomBytes(24).toString('base64url')
  const part3 = randomBytes(32).toString('base64url')
  return [part1, part2, part3].join('.')
}

describe('redaction.js — sanitizeString', () => {
  it('reemplaza una semilla de Stellar válida por [REDACTED]', () => {
    const seed = makeTestSeed()
    expect(STELLAR_SEED_PATTERN.test(seed)).toBe(true)
    expect(sanitizeString(seed)).toBe(REDACTED)
  })

  it('no altera un string normal', () => {
    expect(sanitizeString('hola mundo')).toBe('hola mundo')
  })
})

describe('redaction.js — isSecretKey', () => {
  it('detecta claves con patrones de secreto', () => {
    expect(isSecretKey('secretKey')).toBe(true)
    expect(isSecretKey('password')).toBe(true)
    expect(isSecretKey('token')).toBe(true)
    expect(isSecretKey('authorization')).toBe(true)
    expect(isSecretKey('seed')).toBe(true)
    expect(isSecretKey('private')).toBe(true)
    expect(isSecretKey('credential')).toBe(true)
  })

  it('no detecta claves normales', () => {
    expect(isSecretKey('name')).toBe(false)
    expect(isSecretKey('orderId')).toBe(false)
    expect(isSecretKey('amount')).toBe(false)
    expect(isSecretKey('api_key')).toBe(false) // api_key no está en SECRET_KEY_PATTERN
    expect(isSecretKey('api-key')).toBe(false)
    expect(isSecretKey('apiKey')).toBe(false)
  })
})

describe('redaction.js — redactStringValue', () => {
  it('reemplaza semilla de Stellar por [REDACTED]', () => {
    const seed = makeTestSeed()
    expect(redactStringValue(seed)).toBe(REDACTED)
  })

  it('redacta prefijo Bearer', () => {
    expect(redactStringValue('Bearer abc123')).toBe('Bearer [REDACTED]')
    expect(redactStringValue('bearer token123')).toBe('Bearer [REDACTED]')
  })

  it('redacta JWT de 3 partes', () => {
    const jwt = makeTestJwt()
    expect(redactStringValue(jwt)).toBe('[REDACTED_JWT]')
  })

  it('redacta JWTs dentro de una frase y conserva el resto del texto', () => {
    const jwt = makeTestJwt()
    expect(redactStringValue('Authorization failed for ' + jwt + ': token expired')).toBe(
      'Authorization failed for [REDACTED_JWT]: token expired',
    )
  })

  it('no redacta nombres de dominio ni versiones con puntos', () => {
    expect(redactStringValue('api.example.com')).toBe('api.example.com')
    expect(redactStringValue('v1.2.3')).toBe('v1.2.3')
    expect(redactStringValue('file.name.js')).toBe('file.name.js')
  })

  it('redacta query params sensibles en URLs', () => {
    const url = 'https://api.example.com/endpoint?token=secret123&foo=bar&api_key=key456'
    const result = redactStringValue(url)
    expect(result).toContain('token=[REDACTED]')
    expect(result).toContain('api_key=[REDACTED]')
    expect(result).toContain('foo=bar')
  })

  it('no altera un string normal sin patrones sensibles', () => {
    expect(redactStringValue('mensaje normal')).toBe('mensaje normal')
    expect(redactStringValue('https://example.com?foo=bar')).toBe('https://example.com?foo=bar')
  })
})

describe('redaction.js — redactSensitiveData', () => {
  it('redacta claves sensibles ampliadas (seed, mnemonic, passphrase, signature, xdr, datakey, ciphertext, plaintext, credential)', () => {
    const input = {
      seed: makeTestSeed(),
      mnemonic: 'word1 word2 word3 word4 word5 word6 word7 word8 word9 word10 word11 word12',
      passphrase: 'secret-passphrase',
      signature: 'sig123',
      xdr: 'xdr-data',
      datakey: 'key-data',
      data_key: 'key-data2',
      ciphertext: 'encrypted',
      plaintext: 'decrypted',
      credential: 'cred-data',
      normalField: 'should-remain',
    }
    const result = redactSensitiveData(input)
    expect(result.seed).toBe(REDACTED)
    expect(result.mnemonic).toBe(REDACTED)
    expect(result.passphrase).toBe(REDACTED)
    expect(result.signature).toBe(REDACTED)
    expect(result.xdr).toBe(REDACTED)
    expect(result.datakey).toBe(REDACTED)
    expect(result.data_key).toBe(REDACTED)
    expect(result.ciphertext).toBe(REDACTED)
    expect(result.plaintext).toBe(REDACTED)
    expect(result.credential).toBe(REDACTED)
    expect(result.normalField).toBe('should-remain')
  })

  it('maneja anidamiento', () => {
    const input = {
      user: {
        password: 'secret123',
        profile: {
          apiKey: 'key-123',
        },
      },
    }
    const result = redactSensitiveData(input)
    expect(result.user.password).toBe(REDACTED)
    expect(result.user.profile.apiKey).toBe(REDACTED)
  })

  it('maneja arrays: "tokens" es clave sensible → reemplaza el array completo', () => {
    const input = {
      tokens: ['Bearer token1', 'Bearer token2', 'normal'],
    }
    const result = redactSensitiveData(input)
    expect(result.tokens).toBe(REDACTED)
  })

  it('no muta el objeto original', () => {
    const input = { password: 'secret' }
    redactSensitiveData(input)
    expect(input.password).toBe('secret')
  })

  it('maneja referencias circulares', () => {
    const input = { a: 1 }
    input.self = input
    const result = redactSensitiveData(input)
    expect(result.self).toBe('[CIRCULAR]')
  })

  it('maneja null y undefined', () => {
    expect(redactSensitiveData(null)).toBeNull()
    expect(redactSensitiveData(undefined)).toBeUndefined()
  })

  it('maneja valores primitivos no-string', () => {
    expect(redactSensitiveData(123)).toBe(123)
    expect(redactSensitiveData(true)).toBe(true)
    expect(redactSensitiveData(false)).toBe(false)
  })

  it('redacta api_key, apiKey, api-key en objetos', () => {
    const input = {
      api_key: 'secret1',
      apiKey: 'secret2',
      'api-key': 'secret3',
    }
    const result = redactSensitiveData(input)
    expect(result.api_key).toBe(REDACTED)
    expect(result.apiKey).toBe(REDACTED)
    expect(result['api-key']).toBe(REDACTED)
  })
})

describe('redaction.js — isSensitiveHeaderName / redactRequestHeaders', () => {
  it('detecta headers sensibles por patrón', () => {
    expect(isSensitiveHeaderName('Authorization')).toBe(true)
    expect(isSensitiveHeaderName('authorization')).toBe(true)
    expect(isSensitiveHeaderName('Cookie')).toBe(true)
    expect(isSensitiveHeaderName('cookie')).toBe(true)
    expect(isSensitiveHeaderName('X-Auth-Token')).toBe(true)
    expect(isSensitiveHeaderName('api-key')).toBe(true)
    expect(isSensitiveHeaderName('apikey')).toBe(true)
    expect(isSensitiveHeaderName('X-Key-Id')).toBe(true)
    expect(isSensitiveHeaderName('x-auth')).toBe(true)
    expect(isSensitiveHeaderName('secret')).toBe(true)
  })

  it('no detecta headers normales', () => {
    expect(isSensitiveHeaderName('Content-Type')).toBe(false)
    expect(isSensitiveHeaderName('User-Agent')).toBe(false)
    expect(isSensitiveHeaderName('Accept')).toBe(false)
    expect(isSensitiveHeaderName('X-Request-Id')).toBe(false)
  })

  it('redactRequestHeaders filtra headers sensibles (objeto plano)', () => {
    const headers = {
      Authorization: 'Bearer token',
      'Content-Type': 'application/json',
      Cookie: 'session=abc',
      'X-Custom': 'value',
    }
    const result = redactRequestHeaders(headers)
    expect(result.Authorization).toBeUndefined()
    expect(result.Cookie).toBeUndefined()
    expect(result['Content-Type']).toBe('application/json')
    expect(result['X-Custom']).toBe('value')
  })

  it('redactRequestHeaders filtra headers sensibles (array de objetos)', () => {
    const headers = [
      { name: 'Authorization', value: 'Bearer token' },
      { name: 'Content-Type', value: 'application/json' },
      { name: 'Cookie', value: 'session=abc' },
    ]
    const result = redactRequestHeaders(headers)
    expect(result.length).toBe(1)
    expect(result[0].name).toBe('Content-Type')
  })

  it('redactRequestHeaders maneja null/undefined', () => {
    expect(redactRequestHeaders(null)).toBeNull()
    expect(redactRequestHeaders(undefined)).toBeUndefined()
  })
})

describe('redaction.js — redactSensitiveUrlParams', () => {
  it('redacta parámetros sensibles en query string', () => {
    const url = 'https://api.example.com?token=secret&foo=bar&api_key=key123'
    const result = redactSensitiveUrlParams(url)
    expect(result).toBe('https://api.example.com?token=[REDACTED]&foo=bar&api_key=[REDACTED]')
  })

  it('maneja URLs sin query string', () => {
    expect(redactSensitiveUrlParams('https://api.example.com')).toBe('https://api.example.com')
  })

  it('maneja valores no-string', () => {
    expect(redactSensitiveUrlParams(123)).toBe(123)
    expect(redactSensitiveUrlParams(null)).toBeNull()
  })
})

describe('redaction.js — redactBreadcrumbs', () => {
  it('redacta message y data en breadcrumbs (seed, Bearer, JWT, URL con query)', () => {
    const seed = makeTestSeed()
    const jwt = makeTestJwt()
    const breadcrumbs = [
      { message: 'User logged in with seed ' + seed, data: { userId: '123', password: 'secret' } },
      { message: 'Bearer token123', data: { foo: 'bar' } },
      { message: jwt, data: {} },
      { message: 'https://api.example.com?token=secret123', data: {} },
      { message: 'Normal message', data: { foo: 'bar' } },
    ]
    const result = redactBreadcrumbs(breadcrumbs)
    expect(result[0].message).toBe(REDACTED)
    expect(result[1].message).toBe('Bearer [REDACTED]')
    expect(result[2].message).toBe('[REDACTED_JWT]')
    expect(result[3].message).toContain('token=[REDACTED]')
    expect(result[4].message).toBe('Normal message')
    expect(result[0].data.password).toBe(REDACTED)
    expect(result[0].data.userId).toBe('123')
  })

  it('maneja formato con .values', () => {
    const breadcrumbs = { values: [{ message: 'Bearer token=xyz', data: {} }] }
    const result = redactBreadcrumbs(breadcrumbs)
    expect(result[0].message).toBe('Bearer [REDACTED]')
  })

  it('maneja formato con .items', () => {
    const breadcrumbs = { items: [{ message: 'test', data: {} }] }
    const result = redactBreadcrumbs(breadcrumbs)
    expect(result.length).toBe(1)
  })

  it('maneja null/undefined', () => {
    expect(redactBreadcrumbs(null)).toBeNull()
    expect(redactBreadcrumbs(undefined)).toBeUndefined()
  })
})

describe('redaction.js — redactExceptions', () => {
  it('redacta exception con stacktrace.frames (objeto con vars)', () => {
    const seed = makeTestSeed()
    const exception = {
      values: [
        {
          type: 'Error',
          value: 'Error with seed ' + seed,
          stacktrace: {
            frames: [
              { filename: 'test.js', lineno: 10, colno: 5, vars: { password: 'secret', normal: 'ok' } },
              { filename: 'test.js', lineno: 20, colno: 3, vars: { apiKey: 'key123' } },
            ],
          },
        },
      ],
    }
    const result = redactExceptions(exception)
    expect(result.values[0].value).toBe(REDACTED)
    expect(result.values[0].stacktrace.frames[0].vars.password).toBe(REDACTED)
    expect(result.values[0].stacktrace.frames[0].vars.normal).toBe('ok')
    expect(result.values[0].stacktrace.frames[1].vars.apiKey).toBe(REDACTED)
  })

  it('redacta exception con stacktrace en array legacy', () => {
    const exception = [
      {
        type: 'Error',
        value: 'Error with seed ' + makeTestSeed(),
        stacktrace: [
          { filename: 'test.js', lineno: 10, vars: { secret: 'value' } },
        ],
      },
    ]
    const result = redactExceptions(exception)
    expect(result[0].value).toBe(REDACTED)
    expect(result[0].stacktrace[0].vars.secret).toBe(REDACTED)
  })

  it('maneja exception como objeto con values', () => {
    const exception = {
      values: [
        { value: 'simple error' },
      ],
    }
    const result = redactExceptions(exception)
    expect(result.values[0].value).toBe('simple error')
  })

  it('maneja null/undefined', () => {
    expect(redactExceptions(null)).toBeNull()
    expect(redactExceptions(undefined)).toBeUndefined()
  })
})