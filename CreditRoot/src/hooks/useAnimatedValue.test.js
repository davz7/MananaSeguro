import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook } from '@testing-library/react'
import { useAnimatedValue } from './useAnimatedValue'

describe('useAnimatedValue', () => {
  // The hook derives its state during render and never schedules anything.
  // Fake timers are enabled only so the tests can prove that: if someone
  // later adds a setTimeout/setInterval, the timer-count checks will fail.
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  const renderAnimatedValue = (initialValue) =>
    renderHook(({ value }) => useAnimatedValue(value), {
      initialProps: { value: initialValue },
    })

  describe('Initial render', () => {
    it('should expose the value as display and start the key at 0', () => {
      const { result } = renderAnimatedValue(100)

      expect(result.current).toEqual({ display: 100, key: 0 })
    })

    it('should not schedule any timers', () => {
      renderAnimatedValue(100)

      expect(vi.getTimerCount()).toBe(0)
    })
  })

  describe('Rerendering with the same value', () => {
    it('should keep the key stable', () => {
      const { result, rerender } = renderAnimatedValue(100)

      rerender({ value: 100 })
      rerender({ value: 100 })

      expect(result.current).toEqual({ display: 100, key: 0 })
    })
  })

  describe('Value changes', () => {
    it('should update display and bump the key by one', () => {
      const { result, rerender } = renderAnimatedValue(100)

      rerender({ value: 250 })

      expect(result.current).toEqual({ display: 250, key: 1 })
    })

    it('should bump the key once per change across several updates', () => {
      const { result, rerender } = renderAnimatedValue(100)

      rerender({ value: 250 })
      rerender({ value: 250 })
      rerender({ value: 300 })
      rerender({ value: 425 })

      expect(result.current).toEqual({ display: 425, key: 3 })
    })

    it('should still bump the key when going back to an earlier value', () => {
      // The hook only compares against the previous render, not a history,
      // so 100 -> 250 -> 100 is two changes and must re-trigger the animation.
      const { result, rerender } = renderAnimatedValue(100)

      rerender({ value: 250 })
      rerender({ value: 100 })

      expect(result.current).toEqual({ display: 100, key: 2 })
    })

    it('should treat strings and numbers with the same digits as different values', () => {
      const { result, rerender } = renderAnimatedValue(5)

      rerender({ value: '5' })

      expect(result.current).toEqual({ display: '5', key: 1 })
    })

    it('should not schedule timers when the value changes', () => {
      const { rerender } = renderAnimatedValue(100)

      rerender({ value: 250 })

      expect(vi.getTimerCount()).toBe(0)
    })
  })

  describe('Unmount', () => {
    it('should unmount cleanly without leaving timers behind', () => {
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
      const { rerender, unmount } = renderAnimatedValue(100)

      rerender({ value: 250 })
      unmount()

      expect(vi.getTimerCount()).toBe(0)
      expect(consoleError).not.toHaveBeenCalled()
      consoleError.mockRestore()
    })
  })
})
