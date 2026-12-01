import { describe, it, expect } from 'vitest'
import { validarEvento, tokenTableroValido, calcularEmbudo, PASOS } from './embudo.js'

const ID = '3f2b8c1e-4a5d-4e6f-9a7b-1c2d3e4f5a6b'

describe('validarEvento', () => {
  it('acepta los 5 pasos', () => {
    for (const paso of PASOS) {
      expect(validarEvento({ instalacionId: ID, paso }).ok).toBe(true)
    }
  })

  it('descarta cualquier campo extra: nunca se guarda un dato personal', () => {
    const v = validarEvento({
      instalacionId: ID,
      paso: 'registro',
      plataforma: 'android',
      email: 'ana@example.com',
      usuarioId: 'u-1',
      stellarPublicKey: 'G...',
    })
    expect(v).toEqual({
      ok: true,
      evento: { instalacion_id: ID, paso: 'registro', plataforma: 'android' },
    })
  })

  it.each([
    ['sin cuerpo', null],
    ['arreglo', []],
    ['instalacionId que no es UUID', { instalacionId: 'abc', paso: 'registro' }],
    ['instalacionId que es un correo', { instalacionId: 'ana@example.com', paso: 'registro' }],
    ['paso desconocido', { instalacionId: ID, paso: 'login' }],
    ['plataforma desconocida', { instalacionId: ID, paso: 'meta', plataforma: 'windows' }],
  ])('rechaza %s', (_n, cuerpo) => {
    expect(validarEvento(cuerpo).ok).toBe(false)
  })

  it('normaliza el UUID a minúsculas para que no se cuente dos veces', () => {
    expect(validarEvento({ instalacionId: ID.toUpperCase(), paso: 'meta' }).evento.instalacion_id).toBe(ID)
  })
})

describe('tokenTableroValido', () => {
  const T = 'token-del-tablero-1234'
  it('acepta el token correcto', () => expect(tokenTableroValido(T, T)).toBe(true))
  it('rechaza uno distinto', () => expect(tokenTableroValido('token-del-tablero-9999', T)).toBe(false))
  it('rechaza si falta', () => expect(tokenTableroValido(undefined, T)).toBe(false))
  it('falla cerrada si no hay token configurado', () => expect(tokenTableroValido('', '')).toBe(false))
  it('falla cerrada si el configurado es demasiado corto', () => expect(tokenTableroValido('abc', 'abc')).toBe(false))
})

describe('calcularEmbudo', () => {
  it('calcula conversión desde registro y desde el paso anterior', () => {
    const r = calcularEmbudo([
      { paso: 'registro', instalaciones: 40 },
      { paso: 'perfil', instalaciones: 30 },
      { paso: 'meta', instalaciones: 24 },
      { paso: 'monto', instalaciones: 12 },
      { paso: 'deposito', instalaciones: 9 },
    ])
    expect(r.map((f) => f.paso)).toEqual(PASOS)
    expect(r[0]).toEqual({ paso: 'registro', instalaciones: 40, desdeRegistro: 100, desdeAnterior: null })
    expect(r[1]).toMatchObject({ desdeRegistro: 75, desdeAnterior: 75 })
    expect(r[4]).toMatchObject({ instalaciones: 9, desdeRegistro: 22.5, desdeAnterior: 75 })
  })

  it('siempre devuelve los 5 pasos, aunque falten datos', () => {
    const r = calcularEmbudo([])
    expect(r).toHaveLength(5)
    expect(r.every((f) => f.instalaciones === 0 && f.desdeRegistro === null)).toBe(true)
  })
})
