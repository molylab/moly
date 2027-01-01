import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import type { MolyCardState } from '../../../../shared/update-scenes'
import { reducedMotion } from '../../dom'
import { run } from '../../store'

const SLEEP_AFTER_MS = 40_000

type CardRef = RefObject<HTMLElement | null>

// The state's entrance plays once per version and is saved when it ends. Updating has none: it goes
// on from the picture before it.
export function useEntrance(
  card: CardRef,
  version: string | null,
  state: MolyCardState | null,
  played: boolean
): void {
  useEffect(() => {
    if (!card.current || played || version === null || state === null || state === 'updating')
      return
    const entrance = card.current
      .getAnimations({ subtree: true })
      .filter(({ effect }) => Number.isFinite(Number(effect?.getComputedTiming().endTime)))
    let current = true
    void Promise.allSettled(entrance.map(({ finished }) => finished)).then(() => {
      if (current) run(window.moly.updateEntrancePlayed(version, state))
    })
    return () => {
      current = false
    }
  }, [card, version, state, played])
}

// True once the card was left alone for a while, until the pointer or the focus comes to it.
export function useNap(card: CardRef, active: boolean): boolean {
  const [asleep, setAsleep] = useState(false)
  useEffect(() => {
    const element = card.current
    if (!active || !element) return
    let timer: number | undefined
    const wake = (): void => {
      window.clearTimeout(timer)
      setAsleep(false)
    }
    const wait = (): void => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        if (!element.matches(':hover') && !element.querySelector(':focus-visible')) setAsleep(true)
      }, SLEEP_AFTER_MS)
    }
    wait()
    element.addEventListener('pointerenter', wake)
    element.addEventListener('focusin', wake)
    element.addEventListener('pointerleave', wait)
    element.addEventListener('focusout', wait)
    return () => {
      wake()
      element.removeEventListener('pointerenter', wake)
      element.removeEventListener('focusin', wake)
      element.removeEventListener('pointerleave', wait)
      element.removeEventListener('focusout', wait)
    }
  }, [card, active])
  return asleep
}

// The card grows or shrinks smoothly from one state to the next.
export function useHeightChange(panel: CardRef, state: MolyCardState | null): void {
  const height = useRef<number | null>(null)
  useLayoutEffect(() => {
    const from = height.current
    if (!panel.current || from === null || reducedMotion()) return
    const to = panel.current.offsetHeight
    if (to === from) return
    panel.current.animate([{ height: `${from}px` }, { height: `${to}px` }], {
      duration: 320,
      easing: 'cubic-bezier(.77,0,.175,1)'
    })
  }, [panel, state])
  useEffect(() => {
    const element = panel.current
    if (!element) return
    const observer = new ResizeObserver(() => {
      height.current = element.offsetHeight
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [panel])
}
