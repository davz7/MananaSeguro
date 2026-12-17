import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import i18n from '../i18n'
import { iniciarOnboarding } from '../lib/endpoints'
import { useKyc } from './useKyc'

vi.mock('../lib/endpoints', () => ({
  iniciarOnboarding: vi.fn(),
}))

describe('useKyc', () => {
  let assignMock

  beforeEach(() => {
    vi.clearAllMocks()
    assignMock = vi.fn()
    vi.stubGlobal('location', { ...window.location, assign: assignMock })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('starts with cargando false and error null', () => {
    const { result } = renderHook(() => useKyc())

    expect(result.current.cargando).toBe(false)
    expect(result.current.error).toBeNull()
    expect(typeof result.current.iniciar).toBe('function')
    expect(typeof result.current.verificar).toBe('function')
  })

  describe('iniciar()', () => {
    it('returns { aprobado: true } and calls onAprobado when KYC is already approved', async () => {
      iniciarOnboarding.mockResolvedValueOnce({
        yaCompletado: true,
        kycStatus: 'approved',
        bankAccountStatus: 'active',
      })
      const onAprobado = vi.fn()
      const { result } = renderHook(() => useKyc({ onAprobado }))

      let outcome
      await act(async () => {
        outcome = await result.current.iniciar()
      })

      expect(iniciarOnboarding).toHaveBeenCalledTimes(1)
      expect(outcome).toEqual({ aprobado: true })
      expect(onAprobado).toHaveBeenCalledTimes(1)
      expect(onAprobado).toHaveBeenCalledWith({
        kycStatus: 'approved',
        bankAccountStatus: 'active',
      })
      expect(assignMock).not.toHaveBeenCalled()
      expect(result.current.cargando).toBe(false)
      expect(result.current.error).toBeNull()
    })

    it('succeeds when KYC is approved and onAprobado is omitted', async () => {
      iniciarOnboarding.mockResolvedValueOnce({
        yaCompletado: true,
        kycStatus: 'approved',
        bankAccountStatus: 'active',
      })
      const { result } = renderHook(() => useKyc())

      let outcome
      await act(async () => {
        outcome = await result.current.iniciar()
      })

      expect(outcome).toEqual({ aprobado: true })
      expect(assignMock).not.toHaveBeenCalled()
      expect(result.current.cargando).toBe(false)
      expect(result.current.error).toBeNull()
    })

    it('redirects with window.location.assign when KYC is not approved', async () => {
      const onboardingUrl = 'https://onboarding.example.test/kyc/session-1'
      iniciarOnboarding.mockResolvedValueOnce({
        yaCompletado: false,
        onboardingUrl,
        kycStatus: 'pending',
      })
      const onAprobado = vi.fn()
      const { result } = renderHook(() => useKyc({ onAprobado }))

      let outcome
      await act(async () => {
        outcome = await result.current.iniciar()
      })

      expect(outcome).toEqual({ aprobado: false })
      expect(assignMock).toHaveBeenCalledTimes(1)
      expect(assignMock).toHaveBeenCalledWith(onboardingUrl)
      expect(onAprobado).not.toHaveBeenCalled()
      expect(result.current.error).toBeNull()
    })

    it('returns an error and does not redirect when onboardingUrl is missing', async () => {
      iniciarOnboarding.mockResolvedValueOnce({
        yaCompletado: false,
        kycStatus: 'pending',
      })
      const onAprobado = vi.fn()
      const { result } = renderHook(() => useKyc({ onAprobado }))

      let outcome
      await act(async () => {
        outcome = await result.current.iniciar()
      })

      expect(outcome.aprobado).toBe(false)
      expect(outcome.error).toBeInstanceOf(Error)
      expect(outcome.error.message).toBe(i18n.t('mainScreen.kycUrlError'))
      expect(assignMock).not.toHaveBeenCalled()
      expect(onAprobado).not.toHaveBeenCalled()
      expect(result.current.error).toBe(outcome.error)
      expect(result.current.cargando).toBe(false)
    })

    it('returns { aprobado: false, error } without redirecting or throwing on endpoint error', async () => {
      const apiError = new Error('onboarding unavailable')
      iniciarOnboarding.mockRejectedValueOnce(apiError)
      const onAprobado = vi.fn()
      const { result } = renderHook(() => useKyc({ onAprobado }))

      let outcome
      await act(async () => {
        outcome = await result.current.iniciar()
      })

      expect(outcome).toEqual({ aprobado: false, error: apiError })
      expect(assignMock).not.toHaveBeenCalled()
      expect(onAprobado).not.toHaveBeenCalled()
      expect(result.current.error).toBe(apiError)
      expect(result.current.cargando).toBe(false)
    })

    it('clears a previous error on a subsequent successful call', async () => {
      iniciarOnboarding
        .mockRejectedValueOnce(new Error('temporary failure'))
        .mockResolvedValueOnce({
          yaCompletado: true,
          kycStatus: 'approved',
          bankAccountStatus: 'active',
        })
      const { result } = renderHook(() => useKyc())

      await act(async () => {
        await result.current.iniciar()
      })
      expect(result.current.error).toBeInstanceOf(Error)

      await act(async () => {
        await result.current.iniciar()
      })
      expect(result.current.error).toBeNull()
      expect(result.current.cargando).toBe(false)
    })
  })

  describe('verificar()', () => {
    it('calls onAprobado and returns approved status without redirecting', async () => {
      iniciarOnboarding.mockResolvedValueOnce({
        yaCompletado: true,
        kycStatus: 'approved',
        bankAccountStatus: 'active',
      })
      const onAprobado = vi.fn()
      const { result } = renderHook(() => useKyc({ onAprobado }))

      let outcome
      await act(async () => {
        outcome = await result.current.verificar()
      })

      expect(outcome).toEqual({ aprobado: true, kycStatus: 'approved' })
      expect(onAprobado).toHaveBeenCalledWith({
        kycStatus: 'approved',
        bankAccountStatus: 'active',
      })
      expect(assignMock).not.toHaveBeenCalled()
      expect(result.current.cargando).toBe(false)
      expect(result.current.error).toBeNull()
    })

    it('returns not approved without redirecting or calling onAprobado', async () => {
      iniciarOnboarding.mockResolvedValueOnce({
        yaCompletado: false,
        onboardingUrl: 'https://onboarding.example.test/kyc/session-2',
        kycStatus: 'in_review',
      })
      const onAprobado = vi.fn()
      const { result } = renderHook(() => useKyc({ onAprobado }))

      let outcome
      await act(async () => {
        outcome = await result.current.verificar()
      })

      expect(outcome).toEqual({ aprobado: false, kycStatus: 'in_review' })
      expect(onAprobado).not.toHaveBeenCalled()
      expect(assignMock).not.toHaveBeenCalled()
      expect(result.current.cargando).toBe(false)
      expect(result.current.error).toBeNull()
    })

    it('defaults kycStatus to null when absent from the response', async () => {
      iniciarOnboarding.mockResolvedValueOnce({ yaCompletado: false })
      const { result } = renderHook(() => useKyc())

      let outcome
      await act(async () => {
        outcome = await result.current.verificar()
      })

      expect(outcome).toEqual({ aprobado: false, kycStatus: null })
      expect(result.current.cargando).toBe(false)
    })

    it('returns { aprobado: false, error } and resets cargando on endpoint error', async () => {
      const apiError = new Error('network error')
      iniciarOnboarding.mockRejectedValueOnce(apiError)
      const { result } = renderHook(() => useKyc())

      let outcome
      await act(async () => {
        outcome = await result.current.verificar()
      })

      expect(outcome).toEqual({ aprobado: false, error: apiError })
      expect(assignMock).not.toHaveBeenCalled()
      expect(result.current.error).toBe(apiError)
      expect(result.current.cargando).toBe(false)
    })
  })
})
