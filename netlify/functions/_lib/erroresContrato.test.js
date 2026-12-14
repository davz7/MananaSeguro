import { describe, it, expect } from 'vitest'
import { traducirErrorContrato, ERRORES_CONTRATO, ERRORES_POR_FUNCION } from './erroresContrato.js'

const CONTRATO_AHORRO = 'CA4M25CNPPXIPLXZLJZQBPAOKY5REKUOFNJVTMGJ4RKK4QYNIYIG6NLP'
const CONTRATO_TOKEN = 'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA'

// Salidas reales capturadas en testnet el 15/09/2026. Se conservan
// literales a propósito: son el contrato de facto con el que trabaja el
// traductor, y si el formato cambia estos tests fallan y avisan.
const SIN_TRUSTLINE = `HostError: Error(Contract, #13)

Event log (newest first):
   0: [Diagnostic Event] contract:${CONTRATO_AHORRO}, topics:[error, Error(Contract, #13)], data:"escalating error to VM trap from failed host function call: call"
   2: [Failed Diagnostic Event (not emitted)] contract:${CONTRATO_TOKEN}, topics:[error, Error(Contract, #13)], data:["trustline entry is missing for account", GCVN4GPK]`

const SIN_SALDO = `HostError: Error(Contract, #10)

Event log (newest first):
   0: [Diagnostic Event] contract:${CONTRATO_AHORRO}, topics:[error, Error(Contract, #10)], data:"escalating error to VM trap from failed host function call: call"
   2: [Failed Diagnostic Event (not emitted)] contract:${CONTRATO_TOKEN}, topics:[error, Error(Contract, #10)], data:["resulting balance is not within the allowed range", 0, -20000000, 9223372036854775807]`

function delContratoAhorro(numero) {
  return `HostError: Error(Contract, #${numero})

Event log (newest first):
   0: [Diagnostic Event] contract:${CONTRATO_AHORRO}, topics:[error, Error(Contract, #${numero})], data:"escalating error"`
}

describe('errores del contrato del token', () => {
  it('reconoce la falta de trustline', () => {
    const r = traducirErrorContrato(SIN_TRUSTLINE, CONTRATO_AHORRO)
    expect(r.codigo).toBe('TRUSTLINE_MISSING')
  })

  it('reconoce el saldo insuficiente', () => {
    const r = traducirErrorContrato(SIN_SALDO, CONTRATO_AHORRO)
    expect(r.codigo).toBe('INSUFFICIENT_BALANCE')
  })

  it('no confunde el #10 del token con PrestamoYaLiquidado', () => {
    // El mismo número significa cosas distintas según qué contrato lo
    // emita. Este es el test que protege contra ese error.
    const r = traducirErrorContrato(SIN_SALDO, CONTRATO_AHORRO)
    expect(r.codigo).not.toBe('LOAN_NOT_ELIGIBLE')
  })
})

describe('errores del contrato de ahorro', () => {
  const esperados = {
    1: 'AMOUNT_BELOW_MINIMUM',
    2: 'INVALID_INTENT',
    3: 'INSUFFICIENT_BALANCE',
    4: 'LOCK_ACTIVE',
    5: 'LOAN_NOT_ELIGIBLE',
    6: 'LOAN_NOT_ELIGIBLE',
    7: 'LOAN_NOT_ELIGIBLE',
    8: 'AMOUNT_BELOW_MINIMUM',
    9: 'LOAN_NOT_ELIGIBLE',
    10: 'LOAN_NOT_ELIGIBLE',
    11: 'INVALID_INTENT',
  }

  for (const [numero, codigo] of Object.entries(esperados)) {
    it(`#${numero} (${ERRORES_CONTRATO[numero].nombre}) es ${codigo}`, () => {
      const r = traducirErrorContrato(delContratoAhorro(numero), CONTRATO_AHORRO)
      expect(r.codigo).toBe(codigo)
    })
  }

  it('el detalle nombra el error del contrato', () => {
    const r = traducirErrorContrato(delContratoAhorro(4), CONTRATO_AHORRO)
    expect(r.detalle).toBe('CondicionesRetiroNoCumplidas')
  })
})

describe('lo desconocido no se adivina', () => {
  it('un número fuera del enum queda genérico', () => {
    const r = traducirErrorContrato(delContratoAhorro(99), CONTRATO_AHORRO)
    expect(r.codigo).toBe('SIMULATION_FAILED')
  })

  it('un mensaje sin forma de error queda genérico', () => {
    const r = traducirErrorContrato('algo salió mal', CONTRATO_AHORRO)
    expect(r.codigo).toBe('SIMULATION_FAILED')
  })

  it('un error de un contrato ajeno no se interpreta con nuestro enum', () => {
    const ajeno = `HostError: Error(Contract, #4)

Event log:
   0: [Diagnostic Event] contract:CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC, topics:[error]`
    const r = traducirErrorContrato(ajeno, CONTRATO_AHORRO)
    // Sin esta comprobación se reportaría LOCK_ACTIVE por un fallo que
    // no tiene nada que ver con el bloqueo de fondos.
    expect(r.codigo).toBe('SIMULATION_FAILED')
  })

  it('tolera un mensaje vacío o nulo', () => {
    expect(traducirErrorContrato(null).codigo).toBe('SIMULATION_FAILED')
    expect(traducirErrorContrato('').codigo).toBe('SIMULATION_FAILED')
  })
})

describe('según la función que se llamó', () => {
  // Desde stellar-sdk 17 el error puede llegar sin el registro de eventos:
  // sin la frase del token y sin el id del contrato que falló.
  const corto = (n) => `HostError: Error(Contract, #${n})`

  it('en un depósito, un #10 sin más contexto NO es un error de préstamo', () => {
    // Era el caso real: depositar sin USDC suficiente mostraba
    // «No cumples las condiciones para este préstamo».
    const r = traducirErrorContrato(corto(10), CONTRATO_AHORRO, 'depositar')
    expect(r.codigo).not.toBe('LOAN_NOT_ELIGIBLE')
    expect(r.codigo).toBe('SIMULATION_FAILED')
  })

  it('en un depósito, ningún error de préstamo (#5, #6, #7, #9, #10) se traduce como tal', () => {
    for (const n of [5, 6, 7, 9, 10]) {
      expect(traducirErrorContrato(delContratoAhorro(n), CONTRATO_AHORRO, 'depositar').codigo).toBe(
        'SIMULATION_FAILED'
      )
    }
  })

  it('en un depósito, los errores propios de depositar se siguen traduciendo', () => {
    expect(traducirErrorContrato(delContratoAhorro(1), CONTRATO_AHORRO, 'depositar').codigo).toBe(
      'AMOUNT_BELOW_MINIMUM'
    )
    expect(traducirErrorContrato(delContratoAhorro(2), CONTRATO_AHORRO, 'depositar').codigo).toBe(
      'INVALID_INTENT'
    )
  })

  it('al pagar un préstamo, el #10 sí es PrestamoYaLiquidado', () => {
    const r = traducirErrorContrato(delContratoAhorro(10), CONTRATO_AHORRO, 'pagar_prestamo')
    expect(r).toEqual({ codigo: 'LOAN_NOT_ELIGIBLE', detalle: 'PrestamoYaLiquidado' })
  })

  it('las frases del token se reconocen en cualquier función', () => {
    expect(traducirErrorContrato(SIN_SALDO, CONTRATO_AHORRO, 'depositar').codigo).toBe('INSUFFICIENT_BALANCE')
    expect(traducirErrorContrato(SIN_TRUSTLINE, CONTRATO_AHORRO, 'depositar').codigo).toBe('TRUSTLINE_MISSING')
  })

  it('cada número de ERRORES_POR_FUNCION existe en el enum del contrato', () => {
    for (const numeros of Object.values(ERRORES_POR_FUNCION)) {
      for (const n of numeros) expect(ERRORES_CONTRATO[n]).toBeDefined()
    }
  })
})
