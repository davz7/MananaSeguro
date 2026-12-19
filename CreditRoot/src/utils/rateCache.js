// src/utils/rateCache.js
// Caché compartido en localStorage para las tasas (tipo de cambio, CETES).
// Cada hook pasa su clave y su TTL; el formato guardado es { rate, ts }.

export function readRateCache(key, ttlMs) {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return null
    const { rate, ts } = JSON.parse(raw)
    if (typeof rate !== 'number' || typeof ts !== 'number') return null
    if (Date.now() - ts > ttlMs) return null
    return { rate, ts }
  } catch {
    // cache corrupto o localStorage no disponible
    return null
  }
}

export function writeRateCache(key, rate) {
  try {
    localStorage.setItem(key, JSON.stringify({ rate, ts: Date.now() }))
  } catch {
    // fallo silencioso, el cache es opcional
  }
}
