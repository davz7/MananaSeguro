// Lista los depósitos al contrato hechos desde la app (evidencia de la meta
// de 30 depósitos con hash) y confirma cada uno contra la red.
//
//   node --env-file=.env netlify/functions/scripts/ver-depositos.mjs
//   node --env-file=.env netlify/functions/scripts/ver-depositos.mjs --desde 2026-11-20 --csv depositos.csv
//
// Fuente: tabla intentos_firma (intent_type = 'deposit', estado = 'completado').
// Cada hash se consulta en Horizon: solo cuenta si la red dice successful.
// No imprime correos ni llaves: los testers salen como "tester 1, 2, …".

import { writeFileSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'
import * as StellarSdk from '@stellar/stellar-sdk'
import { HORIZON_TESTNET } from '../_lib/fondeoTestnet.js'

const META = 30
const EXPLORADOR = 'https://stellar.expert/explorer/testnet/tx/'

function argumento(nombre) {
  const i = process.argv.indexOf(nombre)
  return i > -1 ? process.argv[i + 1] : undefined
}
const desde = argumento('--desde') ?? '2026-11-20'
const archivoCsv = argumento('--csv')

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY, {
  auth: { persistSession: false },
})

const { data: intentos, error } = await supabase
  .from('intentos_firma')
  .select('usuario_id, tx_hash, created_at')
  .eq('intent_type', 'deposit')
  .eq('estado', 'completado')
  .not('tx_hash', 'is', null)
  .gte('created_at', desde)
  .order('created_at', { ascending: true })

if (error) {
  console.error('No se pudo leer intentos_firma:', error.message)
  process.exit(1)
}

// Intentos atorados (posible TIMEOUT): conviene revisarlos a mano.
const { count: enProceso } = await supabase
  .from('intentos_firma')
  .select('idempotency_key', { count: 'exact', head: true })
  .eq('intent_type', 'deposit')
  .eq('estado', 'en_proceso')
  .gte('created_at', desde)

// Los usuarios de prueba-depositos.mjs se cuentan aparte: no son testers.
const ids = [...new Set(intentos.map((i) => i.usuario_id))]
const { data: usuarios } = ids.length
  ? await supabase.from('usuarios').select('id, email').in('id', ids)
  : { data: [] }
const deScript = new Set(
  (usuarios ?? []).filter((u) => /^prueba-.*@mananaseguro\.test$/.test(u.email ?? '')).map((u) => u.id)
)

const horizon = new StellarSdk.Horizon.Server(HORIZON_TESTNET)
const testers = new Map()
const filas = []

for (const intento of intentos) {
  let enRed = 'no encontrada'
  let ledger = ''
  try {
    const tx = await horizon.transactions().transaction(intento.tx_hash).call()
    enRed = tx.successful ? 'ok' : 'fallida'
    ledger = tx.ledger_attr ?? tx.ledger ?? ''
  } catch (err) {
    if (err?.response?.status !== 404) enRed = 'error al consultar'
  }
  const origen = deScript.has(intento.usuario_id) ? 'script' : 'tester'
  if (!testers.has(intento.usuario_id)) testers.set(intento.usuario_id, testers.size + 1)
  filas.push({
    n: filas.length + 1,
    fecha: intento.created_at,
    origen,
    tester: testers.get(intento.usuario_id),
    hash: intento.tx_hash,
    enRed,
    ledger,
    enlace: EXPLORADOR + intento.tx_hash,
  })
}

const validos = filas.filter((f) => f.enRed === 'ok' && f.origen === 'tester')
const validosScript = filas.filter((f) => f.enRed === 'ok' && f.origen === 'script')

console.log(`Depósitos desde ${desde}\n`)
for (const f of filas) {
  console.log(
    `${String(f.n).padStart(3)}  ${f.fecha.slice(0, 16).replace('T', ' ')}  ${f.origen === 'script' ? 'script' : 'tester'} ${String(f.tester).padStart(2)}  ${f.enRed.padEnd(12)}  ${f.enlace}`
  )
}
console.log('')
console.log(`Testers reales, confirmados: ${validos.length} / ${META}`)
console.log(`Prueba automática (script):  ${validosScript.length} (no cuentan para la meta)`)
console.log(`Testers distintos:           ${new Set(validos.map((f) => f.tester)).size}`)
if (filas.length !== validos.length) {
  console.log(`Sin confirmar:         ${filas.length - validos.length} (revisar a mano)`)
}
if (enProceso) console.log(`Atorados en proceso:   ${enProceso} (posible TIMEOUT)`)

if (archivoCsv) {
  const encabezado = 'n,fecha,origen,usuario,hash,en_red,ledger,enlace'
  const lineas = filas.map((f) =>
    [f.n, f.fecha, f.origen, f.tester, f.hash, f.enRed, f.ledger, f.enlace].join(',')
  )
  writeFileSync(archivoCsv, [encabezado, ...lineas].join('\n') + '\n')
  console.log(`\nCSV guardado en ${archivoCsv}`)
}
