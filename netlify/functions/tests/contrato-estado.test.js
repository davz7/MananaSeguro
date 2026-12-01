import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import * as StellarSdk from '@stellar/stellar-sdk'
import { crearHandler } from '../contrato-estado.js'
import { issueSession } from '../_lib/session.js'
import { claveDePrueba } from '../_lib/testing/claves.js'
import { crearSupabaseMock } from '../_lib/testing/supabaseMock.js'

const USUARIO = StellarSdk.Keypair.random().publicKey()
let envOriginal

beforeEach(() => {
  envOriginal = { ...process.env }
  process.env.SESSION_SIGNING_KEY = claveDePrueba()
  process.env.SUPABASE_URL = 'https://example.supabase.co'
  process.env.SUPABASE_SERVICE_KEY = 'service-key'
})
afterEach(() => {
  process.env = envOriginal
})

function deps({ clave = USUARIO, rpc } = {}) {
  const supabase = crearSupabaseMock(() => ({ data: clave ? { stellar_public_key: clave } : null }))
  return {
    mock: supabase,
    fabrica: () => ({
      supabase: supabase.cliente,
      rpc,
      contratoId: 'CA4M25CNPPXIPLXZLJZQBPAOKY5REKUOFNJVTMGJ4RKK4QYNIYIG6NLP',
      passphrase: StellarSdk.Networks.TESTNET,
    }),
  }
}

const rpcSinCuenta = {
  getAccount: vi.fn(async () => {
    throw new Error('not found')
  }),
  simulateTransaction: vi.fn(),
}

async function get(handler) {
  const { token } = await issueSession('u-1')
  const r = await handler({ httpMethod: 'GET', headers: { authorization: `Bearer ${token}` } })
  return { status: r.statusCode, cuerpo: JSON.parse(r.body) }
}

describe('GET /api/contrato/estado', () => {
  it('sin sesión responde 401', async () => {
    const r = await crearHandler(deps({ rpc: rpcSinCuenta }).fabrica)({ httpMethod: 'GET', headers: {} })
    expect(r.statusCode).toBe(401)
  })

  it('lee la dirección del usuario de la sesión', async () => {
    const d = deps({ rpc: rpcSinCuenta })
    const r = await get(crearHandler(d.fabrica))
    expect(r.status).toBe(200)
    expect(r.cuerpo).toMatchObject({ ok: true, cuenta: USUARIO, saldoUsdc: '0.0000000' })
    const eq = d.mock.llamadas.find((c) => c.metodo === 'eq')
    expect(eq.args).toEqual(['id', 'u-1'])
  })

  it('sin cuenta custodial responde 404', async () => {
    const r = await get(crearHandler(deps({ clave: null, rpc: rpcSinCuenta }).fabrica))
    expect(r.status).toBe(404)
    expect(r.cuerpo.code).toBe('ACCOUNT_NOT_FOUND')
  })

  it('si la red falla responde 502 READ_FAILED sin filtrar el detalle', async () => {
    const rpc = {
      getAccount: async (g) => new StellarSdk.Account(g, '1'),
      simulateTransaction: async () => ({ error: 'HostError: detalle interno', events: [] }),
    }
    const r = await get(crearHandler(deps({ rpc }).fabrica))
    expect(r.status).toBe(502)
    expect(r.cuerpo.code).toBe('READ_FAILED')
    expect(r.cuerpo.message).not.toMatch(/HostError/)
  })
})
