import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { useScrollReveal } from './useScrollReveal'

// jsdom does not implement IntersectionObserver, so we stub it with a class
// that records every instance. Tests then fire the stored callback by hand
// to simulate the element scrolling in and out of the viewport.
class MockIntersectionObserver {
  static instances = []

  constructor(callback, options) {
    this.callback = callback
    this.options = options
    this.observe = vi.fn()
    this.unobserve = vi.fn()
    this.disconnect = vi.fn()
    MockIntersectionObserver.instances.push(this)
  }

  trigger(isIntersecting) {
    this.callback([{ isIntersecting, target: this.observe.mock.calls[0]?.[0] }], this)
  }
}

describe('useScrollReveal', () => {
  beforeEach(() => {
    MockIntersectionObserver.instances = []
    vi.stubGlobal('IntersectionObserver', MockIntersectionObserver)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  // The ref object must be created outside the render callback: the hook's
  // effect depends on [ref], so a fresh object per render would rebuild
  // the observer every time.
  const renderScrollReveal = (element = document.createElement('div')) => {
    const ref = { current: element }
    const view = renderHook(() => useScrollReveal(ref))
    return { ...view, ref, observer: MockIntersectionObserver.instances[0] }
  }

  describe('Setup', () => {
    it('should start hidden', () => {
      const { result } = renderScrollReveal()

      expect(result.current).toBe(false)
    })

    it('should create a single observer with a 0.15 threshold', () => {
      const { observer } = renderScrollReveal()

      expect(MockIntersectionObserver.instances).toHaveLength(1)
      expect(observer.options).toEqual({ threshold: 0.15 })
    })

    it('should observe the element held by the ref', () => {
      const element = document.createElement('section')
      const { observer } = renderScrollReveal(element)

      expect(observer.observe).toHaveBeenCalledTimes(1)
      expect(observer.observe).toHaveBeenCalledWith(element)
    })

    it('should not call observe when the ref is empty', () => {
      const { result, observer } = renderScrollReveal(null)

      expect(MockIntersectionObserver.instances).toHaveLength(1)
      expect(observer.observe).not.toHaveBeenCalled()
      expect(result.current).toBe(false)
    })

    it('should reuse the observer when rerendered with the same ref', () => {
      const { rerender } = renderScrollReveal()

      rerender()
      rerender()

      expect(MockIntersectionObserver.instances).toHaveLength(1)
    })
  })

  describe('Intersection', () => {
    it('should stay hidden and keep observing while the element is off-screen', () => {
      const { result, observer } = renderScrollReveal()

      act(() => observer.trigger(false))

      expect(result.current).toBe(false)
      expect(observer.disconnect).not.toHaveBeenCalled()
    })

    it('should become visible and disconnect once the element enters the viewport', () => {
      const { result, observer } = renderScrollReveal()

      act(() => observer.trigger(false))
      act(() => observer.trigger(true))

      expect(result.current).toBe(true)
      expect(observer.disconnect).toHaveBeenCalledTimes(1)
    })

    it('should stay visible after the reveal (one-shot)', () => {
      const { result, observer } = renderScrollReveal()

      act(() => observer.trigger(true))
      act(() => observer.trigger(false))

      expect(result.current).toBe(true)
    })
  })

  describe('Cleanup', () => {
    it('should disconnect the observer when unmounted before any intersection', () => {
      const { unmount, observer } = renderScrollReveal()

      expect(observer.disconnect).not.toHaveBeenCalled()

      unmount()

      expect(observer.disconnect).toHaveBeenCalledTimes(1)
    })

    it('should disconnect again on unmount after the element was revealed', () => {
      const { unmount, observer } = renderScrollReveal()

      act(() => observer.trigger(true))
      unmount()

      // Once from the reveal, once from the effect cleanup. Calling
      // disconnect twice is harmless on a real IntersectionObserver.
      expect(observer.disconnect).toHaveBeenCalledTimes(2)
    })

    it('should disconnect on unmount even when the ref was empty', () => {
      const { unmount, observer } = renderScrollReveal(null)

      unmount()

      expect(observer.disconnect).toHaveBeenCalledTimes(1)
    })
  })
})
