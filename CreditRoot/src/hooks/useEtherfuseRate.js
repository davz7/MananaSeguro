import { useEffect, useState } from 'react'
import { MANANA_SEGURO_RATES } from '../data/retirementContent'
import { readRateCache, writeRateCache } from '../utils/rateCache'

const CACHE_KEY = 'manana_seguro_cetes_rate'
const CACHE_TTL_MS = 1000 * 60 * 60 * 24
const FALLBACK_RATE = MANANA_SEGURO_RATES.cetesRate

export function useEtherfuseRate() {
  const [state, setState] = useState(() => {
    const cached = readRateCache(CACHE_KEY, CACHE_TTL_MS)
    if (cached) return buildState(cached.rate, true, new Date(cached.ts), false, null)
    return buildState(FALLBACK_RATE, false, null, true, null)
  })

  useEffect(() => {
    const cached = readRateCache(CACHE_KEY, CACHE_TTL_MS)
    if (cached) return

    let cancelled = false

    async function fetchRate() {
      try {
        // Llama al proxy local de Vite , el SDK corre en Node, sin CORS
        const res = await fetch('/api/cetes-rate')
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const { rate } = await res.json()
        if (!rate || isNaN(rate)) throw new Error('Tasa inválida')
        if (cancelled) return
        writeRateCache(CACHE_KEY, rate)
        setState(buildState(rate, true, new Date(), false, null))
      } catch (err) {
        if (cancelled) return
        console.warn('[useEtherfuseRate] falló, usando fallback:', err.message)
        setState(buildState(FALLBACK_RATE, false, null, false, err.message))
      }
    }

    fetchRate()
    return () => { cancelled = true }
  }, [])

  return state
}

function buildState(cetesRate, isLive, lastUpdated, loading, error) {
  const effectivePlatformRate = cetesRate < MANANA_SEGURO_RATES.cetesFloorTrigger
    ? MANANA_SEGURO_RATES.platformRateFloor
    : MANANA_SEGURO_RATES.platformRate

  // Tasa que realmente recibe el usuario:
  // Banxico bruto − spread Etherfuse − comisión Mañana Seguro
  const etherfuseRate = Math.max(0, cetesRate - MANANA_SEGURO_RATES.etherfuseSpread)
  const userRate = Math.max(0, etherfuseRate - effectivePlatformRate)

  return {
    cetesRate,                                          // 6.49% bruto Banxico
    etherfuseRate: parseFloat(etherfuseRate.toFixed(2)), // 5.59% lo que paga Etherfuse
    userRate: parseFloat(userRate.toFixed(2)),           // 4.59% lo que recibe el usuario
    platformRate: effectivePlatformRate,
    isLive,
    lastUpdated,
    loading,
    error,
  }
}
