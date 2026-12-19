// src/hooks/useExchangeRate.js
// Tipo de cambio USD/MXN en tiempo real desde Banxico
// Caché de 4 horas , Banxico actualiza el FIX una vez al día hábil

import { useEffect, useState } from 'react'
import { readRateCache, writeRateCache } from '../utils/rateCache'

const CACHE_KEY = 'ms_exchange_rate'
const CACHE_TTL_MS = 1000 * 60 * 60 * 4 // 4 horas
const FALLBACK_RATE = 17.50

export function useExchangeRate() {
  const [usdMxn, setUsdMxn] = useState(
    () => readRateCache(CACHE_KEY, CACHE_TTL_MS)?.rate ?? FALLBACK_RATE,
  )
  const [loading, setLoading] = useState(true)
  const [isLive, setIsLive] = useState(false)

  useEffect(() => {
    const cached = readRateCache(CACHE_KEY, CACHE_TTL_MS)
    if (cached) {
      setUsdMxn(cached.rate)
      setIsLive(true)
      setLoading(false)
      return
    }

    let cancelled = false

    async function fetchRate() {
      try {
        const res = await fetch('/api/exchange-rate')
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const data = await res.json()
        if (!data.usdMxn || isNaN(data.usdMxn)) throw new Error('Tipo de cambio inválido')
        if (cancelled) return
        writeRateCache(CACHE_KEY, data.usdMxn)
        setUsdMxn(data.usdMxn)
        setIsLive(data.source === 'banxico')
      } catch (err) {
        console.warn('[useExchangeRate] falló, usando fallback:', err.message)
        if (!cancelled) setIsLive(false)
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    fetchRate()
    return () => { cancelled = true }
  }, [])

  return { usdMxn, loading, isLive }
}
