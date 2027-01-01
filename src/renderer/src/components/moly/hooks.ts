import { useEffect, type RefObject } from 'react'
import { reducedMotion } from '../../dom'

const clamp = (value: number): number => Math.max(-1, Math.min(1, value))

// Moly's eyes follow the pointer: moly-art.css reads where to look from the two properties set on the
// element. The eyes are turned fully reachX pixels aside of its middle and reachY below its top, half
// its size unless given.
export function usePointerLook(
  ref: RefObject<HTMLElement | null>,
  active: boolean,
  reachX?: number,
  reachY?: number
): void {
  useEffect(() => {
    if (!active || reducedMotion()) return
    const look = ({ clientX, clientY }: PointerEvent): void => {
      const element = ref.current
      if (!element) return
      const { left, top, width, height } = element.getBoundingClientRect()
      const x = clamp((clientX - left - width / 2) / (reachX ?? width / 2))
      const y = clamp((clientY - top) / (reachY ?? height / 2))
      element.style.setProperty('--moly-look-x', x.toFixed(3))
      element.style.setProperty('--moly-look-y', y.toFixed(3))
    }
    window.addEventListener('pointermove', look)
    return () => window.removeEventListener('pointermove', look)
  }, [ref, active, reachX, reachY])
}
