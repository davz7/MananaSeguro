import * as StellarSdk from '@stellar/stellar-sdk'

/**
 * Lectura del estado de un usuario en el contrato (T09).
 *
 * Las funciones `ver_*` del contrato son de solo lectura: se simulan sin
 * firmar ni enviar nada, así que leer no cuesta comisiones ni requiere la
 * llave del usuario. Cada función se simula por separado (una transacción
 * de Soroban admite una sola invocación) y en paralelo.
 *
 * Los montos se devuelven como texto decimal con 7 decimales, calculados con
 * BigInt: pasar i128 por Number perdería precisión.
 */

const DECIMALES = 7n
const STROOPS_POR_USDC = 10n ** DECIMALES

export class LecturaError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'LecturaError'
    this.code = code
  }
}

/** 100000000n → "10.0000000" */
export function stroopsATexto(stroops) {
  const valor = BigInt(stroops)
  const negativo = valor < 0n
  const abs = negativo ? -valor : valor
  const entero = abs / STROOPS_POR_USDC
  const fraccion = (abs % STROOPS_POR_USDC).toString().padStart(Number(DECIMALES), '0')
  return `${negativo ? '-' : ''}${entero}.${fraccion}`
}

async function simularLectura({ rpc, contratoId, passphrase, cuenta, funcion, usuario }) {
  const tx = new StellarSdk.TransactionBuilder(cuenta, {
    fee: StellarSdk.BASE_FEE,
    networkPassphrase: passphrase,
  })
    .addOperation(
      new StellarSdk.Contract(contratoId).call(
        funcion,
        StellarSdk.nativeToScVal(usuario, { type: 'address' })
      )
    )
    .setTimeout(30)
    .build()

  const sim = await rpc.simulateTransaction(tx)
  if (StellarSdk.rpc.Api.isSimulationError(sim)) {
    throw new LecturaError('READ_FAILED', `${funcion}: ${String(sim.error)}`)
  }
  if (!sim.result?.retval) {
    throw new LecturaError('READ_FAILED', `${funcion}: la simulación no devolvió valor`)
  }
  return StellarSdk.scValToNative(sim.result.retval)
}

/**
 * USDC que el usuario tiene en su cuenta (fuera del contrato de ahorro), en
 * stroops. Se lee con la función `balance` del contrato del token (SAC).
 *
 * Devuelve null si no se puede saber —cuenta inexistente, token no
 * configurado o fallo del RPC—: quien llama decide qué hacer sin el dato, en
 * lugar de tratar "no sé" como "cero".
 *
 * @param {string} usuario
 * @param {{ rpc: object, usdcContratoId?: string, passphrase: string, cuenta?: object }} deps
 * @returns {Promise<bigint | null>}
 */
export async function leerSaldoUsdc(usuario, { rpc, usdcContratoId, passphrase, cuenta }) {
  if (!usdcContratoId) return null
  try {
    const origen = cuenta ?? (await rpc.getAccount(usuario))
    const valor = await simularLectura({
      rpc,
      contratoId: usdcContratoId,
      passphrase,
      cuenta: origen,
      funcion: 'balance',
      usuario,
    })
    return BigInt(valor)
  } catch {
    return null
  }
}

/**
 * @param {string} usuario  Dirección G... custodial del usuario
 * @param {{ rpc: object, contratoId: string, passphrase: string, usdcContratoId?: string, ahora?: () => Date }} deps
 */
export async function leerEstadoContrato(usuario, { rpc, contratoId, passphrase, usdcContratoId, ahora = () => new Date() }) {
  // La simulación necesita una cuenta de origen existente. Si la cuenta del
  // usuario aún no existe en la red (T03 no ha corrido), no puede tener nada
  // en el contrato: se responde en cero sin consultar más.
  let cuenta
  try {
    cuenta = await rpc.getAccount(usuario)
  } catch {
    return estadoVacio(usuario, ahora, false)
  }

  const base = { rpc, contratoId, passphrase, cuenta, usuario }
  let balance, retiro, meta, depositos, prestamo
  try {
    ;[balance, retiro, meta, depositos, prestamo] = await Promise.all([
      simularLectura({ ...base, funcion: 'ver_balance' }),
      simularLectura({ ...base, funcion: 'ver_retiro' }),
      simularLectura({ ...base, funcion: 'ver_meta' }),
      simularLectura({ ...base, funcion: 'ver_depositos' }),
      simularLectura({ ...base, funcion: 'ver_prestamo' }),
    ])
  } catch (err) {
    if (err instanceof LecturaError) throw err
    throw new LecturaError('READ_FAILED', err?.message ?? 'Error al leer el contrato')
  }

  const retiroSeg = BigInt(retiro)
  const [saldoPrestamo, mesesPagados] = prestamo

  // USDC disponible en la cuenta para depositar. Es opcional: si no se puede
  // leer, el estado del contrato se devuelve igual, con el dato en null.
  const extra = {}
  if (usdcContratoId) {
    const disponible = await leerSaldoUsdc(usuario, { rpc, usdcContratoId, passphrase, cuenta })
    extra.disponibleUsdc = disponible === null ? null : stroopsATexto(disponible)
  }

  return {
    cuenta: usuario,
    cuentaActiva: true,
    saldoUsdc: stroopsATexto(balance),
    metaUsdc: stroopsATexto(meta),
    depositos: Number(depositos),
    // 0 = aún no deposita: el contrato fija la fecha en el primer depósito.
    fechaDesbloqueo: retiroSeg > 0n ? new Date(Number(retiroSeg) * 1000).toISOString() : null,
    prestamo: {
      saldoUsdc: stroopsATexto(saldoPrestamo),
      mesesPagados: Number(mesesPagados),
    },
    ...extra,
    leidoEn: ahora().toISOString(),
  }
}

function estadoVacio(usuario, ahora, cuentaActiva) {
  return {
    cuenta: usuario,
    cuentaActiva,
    saldoUsdc: '0.0000000',
    metaUsdc: '0.0000000',
    depositos: 0,
    fechaDesbloqueo: null,
    prestamo: { saldoUsdc: '0.0000000', mesesPagados: 0 },
    leidoEn: ahora().toISOString(),
  }
}
