// Prueba automática de punta a punta contra el backend desplegado:
// crea usuarios de prueba, prepara su cuenta testnet (5 USDC de la
// tesorería) y hace depósitos al contrato por la misma API que usa la app.
//
//   node --env-file=.env netlify/functions/scripts/prueba-depositos.mjs --usuarios 3 --si
//
// Opciones:
//   --usuarios N    usuarios de prueba a crear (por defecto 3, máximo 15)
//   --depositos N   depósitos por usuario (por defecto 2, máximo 2: 5 USDC alcanzan para 2 de 2)
//   --api URL       backend (por defecto https://manana-seguro.netlify.app)
//   --si            confirma que gastará 5 USDC de la tesorería por usuario
//
// Los usuarios se crean con correo prueba-…@mananaseguro.test, para que
// ver-depositos.mjs los cuente aparte de los testers reales. Esto es una
// prueba técnica (T23), no evidencia de uso por personas.

import { randomUUID } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { createCustodialAccount } from '../_lib/custody.js'
import { issueSession } from '../_lib/session.js'

const MONTO_USDC = 2
const ANIOS_BLOQUEO = 5

function argumento(nombre, porDefecto) {
  const i = process.argv.indexOf(nombre)
  return i > -1 ? process.argv[i + 1] : porDefecto
}
const usuarios = Math.min(Number(argumento('--usuarios', 3)), 15)
const depositos = Math.min(Number(argumento('--depositos', 2)), 2)
const API = argumento('--api', 'https://manana-seguro.netlify.app').replace(/\/$/, '')

if (!Number.isInteger(usuarios) || usuarios < 1 || !Number.isInteger(depositos) || depositos < 1) {
  console.error('--usuarios y --depositos deben ser enteros mayores a 0')
  process.exit(1)
}
if (!process.argv.includes('--si')) {
  console.log(`Esto creará ${usuarios} usuario(s) de prueba y gastará ${usuarios * 5} USDC de la tesorería.`)
  console.log(`Hará ${usuarios * depositos} depósito(s) contra ${API}.`)
  console.log('Agrega --si para ejecutarlo.')
  process.exit(0)
}

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY, {
  auth: { persistSession: false },
})
const esperar = (ms) => new Promise((r) => setTimeout(r, ms))

async function llamar(ruta, token, cuerpo, timeoutMs = 40_000) {
  const res = await fetch(API + ruta, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
    signal: AbortSignal.timeout(timeoutMs),
  })
  const datos = await res.json().catch(() => ({}))
  return { status: res.status, datos }
}

async function crearUsuario() {
  const id = randomUUID()
  const custodia = await createCustodialAccount(id)
  const { error } = await supabase.from('usuarios').insert({
    id,
    email: `prueba-${Date.now()}-${id.slice(0, 6)}@mananaseguro.test`,
    nombre: 'Usuario de prueba',
    customer_id: randomUUID(),
    bank_account_id: randomUUID(),
    kyc_status: 'pending',
    bank_account_status: 'pending',
    ...custodia,
  })
  if (error) throw new Error('No se pudo crear el usuario: ' + error.message)
  return id
}

// Reintenta mientras la preparación siga en curso (mismo criterio que la app).
async function prepararCuenta(token) {
  for (let intento = 1; intento <= 6; intento++) {
    const { status, datos } = await llamar('/api/cuenta/preparar', token)
    if (status === 200 && datos.ok) return
    const reintentable = ['IN_PROGRESS', 'TIMEOUT', 'SUBMISSION_FAILED'].includes(datos.code)
    if (!reintentable) throw new Error(`preparar: ${status} ${datos.code ?? ''}`)
    await esperar(Math.min(2000 * 2 ** (intento - 1), 30_000))
  }
  throw new Error('preparar: no terminó tras 6 intentos')
}

// Misma clave en los reintentos: si el primero sí llegó, no se firma dos veces.
async function depositar(token) {
  const idempotencyKey = randomUUID()
  const cuerpo = {
    intent: { type: 'deposit', amountUsdc: MONTO_USDC, lockYears: ANIOS_BLOQUEO },
    idempotencyKey,
  }
  for (let intento = 1; intento <= 4; intento++) {
    const { status, datos } = await llamar('/api/sign-intent', token, cuerpo)
    if (status === 200 && datos.ok) return datos.transactionHash
    if (!['IN_PROGRESS', 'TIMEOUT'].includes(datos.code)) {
      throw new Error(`depósito: ${status} ${datos.code ?? ''}`)
    }
    await esperar(10_000)
  }
  throw new Error('depósito: sin confirmar tras 4 intentos (revisar con ver-depositos.mjs)')
}

const resumen = { ok: 0, fallidos: 0 }
const inicio = Date.now()

for (let u = 1; u <= usuarios; u++) {
  try {
    const id = await crearUsuario()
    const { token } = await issueSession(id)
    console.log(`Usuario ${u}/${usuarios} creado. Preparando cuenta…`)
    await prepararCuenta(token)
    for (let d = 1; d <= depositos; d++) {
      try {
        const t0 = Date.now()
        const hash = await depositar(token)
        resumen.ok++
        console.log(`  depósito ${d}: ${((Date.now() - t0) / 1000).toFixed(1)} s  https://stellar.expert/explorer/testnet/tx/${hash}`)
      } catch (err) {
        resumen.fallidos++
        console.error(`  depósito ${d} falló: ${err.message}`)
      }
    }
  } catch (err) {
    resumen.fallidos += depositos
    console.error(`Usuario ${u} falló: ${err.message}`)
  }
}

console.log('')
console.log(`Depósitos confirmados: ${resumen.ok}`)
console.log(`Fallidos:              ${resumen.fallidos}`)
console.log(`Duración total:        ${((Date.now() - inicio) / 1000).toFixed(0)} s`)
process.exit(resumen.fallidos ? 1 : 0)
