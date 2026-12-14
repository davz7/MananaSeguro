// netlify/functions/_lib/orderStateMachine.js
//
// Maquina de estados de ordenes de depósito.
//
// Estados confirmados:
//   creando   → la fila se registra ANTES de pedir la orden a Etherfuse.
//               Significa "todavía no sabemos qué tiene Etherfuse": por eso
//               acepta cualquier estado real que Etherfuse reporte después.
//               Así ninguna orden creada allá queda sin registro aquí.
//   created   → Etherfuse confirmó la orden y devolvió la CLABE
//   funded    → asignado por webhook order_updated de Etherfuse
//   completed → asignado por webhook order_updated de Etherfuse

const TRANSICIONES_VALIDAS = {
  null: ['creando', 'created'],

  creando: ['created', 'funded', 'completed', 'failed', 'cancelled'],
  created: ['funded', 'failed', 'cancelled'],
  funded: ['completed', 'failed'],

  completed: [],
  failed: [],
  cancelled: [],
}

export function canTransition(estadoActual, estadoNuevo) {
  const destinosValidos = TRANSICIONES_VALIDAS[estadoActual]
  if (!destinosValidos) return false
  return destinosValidos.includes(estadoNuevo)
}

export function applyTransition(estadoActual, estadoNuevo) {
  if (!canTransition(estadoActual, estadoNuevo)) {
    throw new Error(`Transición inválida: ${estadoActual ?? '(nueva)'} → ${estadoNuevo}`)
  }
  return estadoNuevo
}

export const ESTADOS_TERMINALES = ['completed', 'failed', 'cancelled']