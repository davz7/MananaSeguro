import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { corsHeaders } from './cors.js'
import { handler as authGoogleHandler } from '../auth-google.js'
import { handler as cetesRateHandler } from '../cetes-rate.js'
import { handler as contratoEstadoHandler } from '../contrato-estado.js'
import { handler as cuentaPrepararHandler } from '../cuenta-preparar.js'
import { handler as embudoHandler } from '../embudo.js'
import { handler as etherfuseDepositHandler } from '../etherfuse-deposit.js'
import { handler as etherfuseOnboardingHandler } from '../etherfuse-onboarding.js'
import { handler as exchangeRateHandler } from '../exchange-rate.js'
import { handler as metasHandler } from '../metas.js'
import { handler as orderStatusHandler } from '../order-status.js'
import { handler as signIntentHandler } from '../sign-intent.js'

describe('corsHeaders', () => {
  let originalAllowedOrigins

  beforeEach(() => {
    originalAllowedOrigins = process.env.ALLOWED_ORIGINS
    delete process.env.ALLOWED_ORIGINS
  })

  afterEach(() => {
    if (originalAllowedOrigins === undefined) {
      delete process.env.ALLOWED_ORIGINS
    } else {
      process.env.ALLOWED_ORIGINS = originalAllowedOrigins
    }
  })

  it('devuelve * y no incluye Vary cuando ALLOWED_ORIGINS no está definida', () => {
    const headers = corsHeaders({ headers: { origin: 'https://evil.example' } })
    expect(headers).toEqual({
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
    })
    expect(headers.Vary).toBeUndefined()
  })

  it('devuelve * cuando ALLOWED_ORIGINS está vacía o solo tiene espacios', () => {
    process.env.ALLOWED_ORIGINS = '   ,  '
    const headers = corsHeaders({ headers: { origin: 'https://app.example.com' } })
    expect(headers['Access-Control-Allow-Origin']).toBe('*')
    expect(headers.Vary).toBeUndefined()
  })

  it('refleja el Origin permitido y añade Vary: Origin cuando ALLOWED_ORIGINS está definida', () => {
    process.env.ALLOWED_ORIGINS = 'https://app.example.com, http://localhost:5173'

    const res1 = corsHeaders({ headers: { origin: 'https://app.example.com' } })
    expect(res1['Access-Control-Allow-Origin']).toBe('https://app.example.com')
    expect(res1.Vary).toBe('Origin')

    const res2 = corsHeaders({ headers: { Origin: 'http://localhost:5173' } })
    expect(res2['Access-Control-Allow-Origin']).toBe('http://localhost:5173')
    expect(res2.Vary).toBe('Origin')

    const res3 = corsHeaders({ headers: { ORIGIN: 'https://app.example.com' } })
    expect(res3['Access-Control-Allow-Origin']).toBe('https://app.example.com')
    expect(res3.Vary).toBe('Origin')
  })

  it('no refleja un Origin desconocido ni cae en * cuando ALLOWED_ORIGINS está definida', () => {
    process.env.ALLOWED_ORIGINS = 'https://app.example.com,http://localhost:5173'

    const headers = corsHeaders({ headers: { origin: 'https://attacker.example' } })
    expect(headers['Access-Control-Allow-Origin']).toBeUndefined()
    expect(headers.Vary).toBe('Origin')
  })

  it('no incluye Access-Control-Allow-Origin cuando falta el header Origin y ALLOWED_ORIGINS está definida', () => {
    process.env.ALLOWED_ORIGINS = 'https://app.example.com'

    expect(corsHeaders({ headers: {} })['Access-Control-Allow-Origin']).toBeUndefined()
    expect(corsHeaders(undefined)['Access-Control-Allow-Origin']).toBeUndefined()
    expect(corsHeaders(undefined).Vary).toBe('Origin')
  })

  it('conserva Allow-Methods y Allow-Headers específicos de cada función', () => {
    const headers = corsHeaders(
      { headers: {} },
      {
        methods: 'GET, POST, OPTIONS',
        headers: 'Content-Type, Authorization, x-tablero-token',
      }
    )

    expect(headers).toEqual({
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-tablero-token',
    })
  })

  describe('preflight OPTIONS en las 11 funciones migradas', () => {
    const handlers = [
      ['auth-google', authGoogleHandler, 'POST, OPTIONS', 'Content-Type, Authorization'],
      ['cetes-rate', cetesRateHandler, undefined, undefined],
      ['contrato-estado', contratoEstadoHandler, 'GET, OPTIONS', 'Content-Type, Authorization'],
      ['cuenta-preparar', cuentaPrepararHandler, 'POST, OPTIONS', 'Content-Type, Authorization'],
      ['embudo', embudoHandler, 'GET, POST, OPTIONS', 'Content-Type, Authorization, x-tablero-token'],
      ['etherfuse-deposit', etherfuseDepositHandler, 'POST, OPTIONS', 'Content-Type, Authorization'],
      ['etherfuse-onboarding', etherfuseOnboardingHandler, 'POST, OPTIONS', 'Content-Type, Authorization'],
      ['exchange-rate', exchangeRateHandler, undefined, undefined],
      ['metas', metasHandler, 'GET, POST, PATCH, DELETE, OPTIONS', 'Content-Type, Authorization'],
      ['order-status', orderStatusHandler, 'GET, OPTIONS', 'Content-Type, Authorization'],
      ['sign-intent', signIntentHandler, 'POST, OPTIONS', 'Content-Type, Authorization'],
    ]

    it.each(handlers)(
      '%s responde 200 en OPTIONS con * por defecto y sus cabeceras propias',
      async (_nombre, fn, expectedMethods, expectedHeaders) => {
        const res = await fn({ httpMethod: 'OPTIONS', headers: {} })
        expect(res.statusCode).toBe(200)
        expect(res.body).toBe('')
        expect(res.headers['Access-Control-Allow-Origin']).toBe('*')
        expect(res.headers['Access-Control-Allow-Methods']).toBe(expectedMethods)
        expect(res.headers['Access-Control-Allow-Headers']).toBe(expectedHeaders)
      }
    )

    it.each(handlers)(
      '%s responde 200 en OPTIONS respetando ALLOWED_ORIGINS',
      async (_nombre, fn) => {
        process.env.ALLOWED_ORIGINS = 'https://app.example.com'

        const allowed = await fn({
          httpMethod: 'OPTIONS',
          headers: { origin: 'https://app.example.com' },
        })
        expect(allowed.statusCode).toBe(200)
        expect(allowed.headers['Access-Control-Allow-Origin']).toBe('https://app.example.com')
        expect(allowed.headers.Vary).toBe('Origin')

        const denied = await fn({
          httpMethod: 'OPTIONS',
          headers: { origin: 'https://otro.example.com' },
        })
        expect(denied.statusCode).toBe(200)
        expect(denied.headers['Access-Control-Allow-Origin']).toBeUndefined()
        expect(denied.headers.Vary).toBe('Origin')
      }
    )
  })
})
