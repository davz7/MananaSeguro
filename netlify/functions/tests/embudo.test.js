import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { crearHandler } from '../embudo.js'
import { issueSession } from '../_lib/session.js'
import { claveDePrueba } from '../_lib/testing/claves.js'
import { crearSupabaseMock } from '../_lib/testing/supabaseMock.js'

const ID = '3f2b8c1e-4a5d-4e6f-9a7b-1c2d3e4f5a6b'
const TOKEN = 'token-del-tablero-1234'
let envOriginal, mock

beforeEach(() => {
  envOriginal = { ...process.env }
  process.env.SESSION_SIGNING_KEY = claveDePrueba()
  process.env.SUPABASE_URL = 'https://example.supabase.co'
  process.env.SUPABASE_SERVICE_KEY = 'service-key'
  process.env.EMBUDO_TABLERO_TOKEN = TOKEN
  mock = crearSupabaseMock(() => ({
    data: [
      { paso: 'registro', instalaciones: 10 },
      { paso: 'deposito', instalaciones: 4 },
    ],
    error: null,
  }))
})
afterEach(() => {
  process.env = envOriginal
})

const handler = () => crearHandler(() => mock.cliente)

async function post(body, conSesion = true) {
  const headers = {}
  if (conSesion) headers.authorization = `Bearer ${(await issueSession('u-1')).token}`
  return handler()({ httpMethod: 'POST', path: '/api/embudo', headers, body: JSON.stringify(body) })
}

describe('POST /api/embudo', () => {
  it('sin sesión responde 401 y no guarda nada', async () => {
    const r = await post({ instalacionId: ID, paso: 'registro' }, false)
    expect(r.statusCode).toBe(401)
    expect(mock.llamadas).toHaveLength(0)
  })

  it('guarda solo instalación y paso, nunca el usuario de la sesión', async () => {
    const r = await post({ instalacionId: ID, paso: 'registro', email: 'ana@example.com' })
    expect(r.statusCode).toBe(200)
    const upsert = mock.llamadas.find((c) => c.metodo === 'upsert')
    expect(upsert.args[0]).toEqual({ instalacion_id: ID, paso: 'registro' })
    expect(JSON.stringify(upsert.args[0])).not.toMatch(/u-1|ana@/)
    expect(upsert.args[1]).toMatchObject({ onConflict: 'instalacion_id,paso', ignoreDuplicates: true })
  })

  it('un paso inválido responde 400 sin tocar la base de datos', async () => {
    const r = await post({ instalacionId: ID, paso: 'hackeo' })
    expect(r.statusCode).toBe(400)
    expect(mock.llamadas.some((c) => c.metodo === 'from')).toBe(false)
  })
})

describe('GET /api/embudo/resumen', () => {
  const get = (headers) => handler()({ httpMethod: 'GET', path: '/api/embudo/resumen', headers })

  it('sin token responde 401', async () => {
    expect((await get({})).statusCode).toBe(401)
  })

  it('con token devuelve los 5 pasos con conversión', async () => {
    const r = await get({ 'x-tablero-token': TOKEN })
    const cuerpo = JSON.parse(r.body)
    expect(r.statusCode).toBe(200)
    expect(cuerpo.pasos).toHaveLength(5)
    expect(cuerpo.pasos[4]).toMatchObject({ paso: 'deposito', instalaciones: 4, desdeRegistro: 40 })
  })

  it('sin EMBUDO_TABLERO_TOKEN configurado nadie entra', async () => {
    delete process.env.EMBUDO_TABLERO_TOKEN
    expect((await get({ 'x-tablero-token': TOKEN })).statusCode).toBe(401)
  })
})
