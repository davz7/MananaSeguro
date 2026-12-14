import { describe, it, expect, vi } from 'vitest'
import * as StellarSdk from '@stellar/stellar-sdk'
import { leerEstadoContrato, stroopsATexto, LecturaError } from './lecturaContrato.js'

const PASSPHRASE = StellarSdk.Networks.TESTNET
const CONTRATO = 'CA4M25CNPPXIPLXZLJZQBPAOKY5REKUOFNJVTMGJ4RKK4QYNIYIG6NLP'
const USUARIO = StellarSdk.Keypair.random().publicKey()
const TOKEN = 'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA'
const AHORA = () => new Date('2026-11-30T12:00:00Z')

const sc = {
  i128: (v) => StellarSdk.nativeToScVal(BigInt(v), { type: 'i128' }),
  u64: (v) => StellarSdk.nativeToScVal(BigInt(v), { type: 'u64' }),
  u32: (v) => StellarSdk.nativeToScVal(v, { type: 'u32' }),
  tupla: (a, b) => StellarSdk.xdr.ScVal.scvVec([sc.i128(a), sc.u32(b)]),
}

function rpcFalso(valores, { cuentaExiste = true, falla = null } = {}) {
  return {
    getAccount: vi.fn(async (g) => {
      if (!cuentaExiste) throw new Error('Account not found')
      return new StellarSdk.Account(g, '1')
    }),
    simulateTransaction: vi.fn(async (tx) => {
      const funcion = String(tx.operations[0].func.invokeContract.functionName)
      if (falla === funcion) return { error: 'HostError: archived entry', events: [] }
      return { result: { retval: valores[funcion] }, events: [], latestLedger: 1 }
    }),
  }
}

const valoresBase = {
  ver_balance: sc.i128(100_000_000n), // 10 USDC
  ver_retiro: sc.u64(1_900_000_000n),
  ver_meta: sc.i128(1_000_000_000n), // 100 USDC
  ver_depositos: sc.u32(3),
  ver_prestamo: sc.tupla(25_000_000n, 2),
}

const deps = (rpc) => ({ rpc, contratoId: CONTRATO, passphrase: PASSPHRASE, ahora: AHORA })

describe('stroopsATexto', () => {
  it.each([
    [0n, '0.0000000'],
    [1n, '0.0000001'],
    [100_000_000n, '10.0000000'],
    [123_456_789n, '12.3456789'],
    [-5n, '-0.0000005'],
    // Más allá de Number.MAX_SAFE_INTEGER no pierde precisión.
    [123456789012345678901n, '12345678901234.5678901'],
  ])('%s → %s', (stroops, texto) => {
    expect(stroopsATexto(stroops)).toBe(texto)
  })
})

describe('leerEstadoContrato', () => {
  it('lee y decodifica las cinco funciones', async () => {
    const rpc = rpcFalso(valoresBase)
    const r = await leerEstadoContrato(USUARIO, deps(rpc))
    expect(r).toEqual({
      cuenta: USUARIO,
      cuentaActiva: true,
      saldoUsdc: '10.0000000',
      metaUsdc: '100.0000000',
      depositos: 3,
      fechaDesbloqueo: new Date(1_900_000_000 * 1000).toISOString(),
      prestamo: { saldoUsdc: '2.5000000', mesesPagados: 2 },
      leidoEn: '2026-11-30T12:00:00.000Z',
    })
    expect(rpc.simulateTransaction).toHaveBeenCalledTimes(5)
  })

  it('consulta al contrato configurado con la dirección del usuario', async () => {
    const rpc = rpcFalso(valoresBase)
    await leerEstadoContrato(USUARIO, deps(rpc))
    const tx = rpc.simulateTransaction.mock.calls[0][0]
    // Se comprueba sobre el XDR de la transacción, que es lo que llega a la red.
    const xdr = StellarSdk.TransactionBuilder.fromXDR(tx.toXDR(), PASSPHRASE)
    const inv = xdr.operations[0].func.invokeContract
    expect(String(inv.functionName)).toBe('ver_balance')
    expect(StellarSdk.Address.fromScAddress(inv.contractAddress).toString()).toBe(CONTRATO)
    expect(StellarSdk.scValToNative(inv.args[0])).toBe(USUARIO)
  })

  it('sin depósitos, la fecha de desbloqueo es null', async () => {
    const rpc = rpcFalso({ ...valoresBase, ver_retiro: sc.u64(0n), ver_depositos: sc.u32(0) })
    const r = await leerEstadoContrato(USUARIO, deps(rpc))
    expect(r.fechaDesbloqueo).toBeNull()
  })

  it('si la cuenta no existe en la red, responde en cero sin simular', async () => {
    const rpc = rpcFalso(valoresBase, { cuentaExiste: false })
    const r = await leerEstadoContrato(USUARIO, deps(rpc))
    expect(r).toMatchObject({ cuentaActiva: false, saldoUsdc: '0.0000000', fechaDesbloqueo: null })
    expect(rpc.simulateTransaction).not.toHaveBeenCalled()
  })

  it('con el token configurado, devuelve el USDC disponible en la cuenta', async () => {
    const rpc = rpcFalso({ ...valoresBase, balance: sc.i128(10_000_000n) }) // 1 USDC
    const r = await leerEstadoContrato(USUARIO, { ...deps(rpc), usdcContratoId: TOKEN })
    expect(r.disponibleUsdc).toBe('1.0000000')
    expect(r.saldoUsdc).toBe('10.0000000')
  })

  it('si el saldo del token no se puede leer, disponibleUsdc es null y lo demás sigue', async () => {
    const rpc = rpcFalso(valoresBase, { falla: 'balance' })
    const r = await leerEstadoContrato(USUARIO, { ...deps(rpc), usdcContratoId: TOKEN })
    expect(r.disponibleUsdc).toBeNull()
    expect(r.saldoUsdc).toBe('10.0000000')
  })

  it('sin token configurado no consulta el saldo ni agrega el campo', async () => {
    const rpc = rpcFalso(valoresBase)
    const r = await leerEstadoContrato(USUARIO, deps(rpc))
    expect(r).not.toHaveProperty('disponibleUsdc')
  })

  it('si una lectura falla, lanza READ_FAILED', async () => {
    const rpc = rpcFalso(valoresBase, { falla: 'ver_retiro' })
    await expect(leerEstadoContrato(USUARIO, deps(rpc))).rejects.toMatchObject({
      code: 'READ_FAILED',
    })
    await expect(leerEstadoContrato(USUARIO, deps(rpc))).rejects.toBeInstanceOf(LecturaError)
  })
})
