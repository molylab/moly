import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import type { MolyCardState } from '../../../../shared/update-scenes'
import { reducedMotion } from '../../dom'
import { homesOn, placeUnder, walkStep } from './walk'

const WALK_PX_PER_S = 210
const RUN_PX_PER_S = 520
// A target this near is not worth getting up for.
const NEAR_PX = 3

type Heading = 'left' | 'right'

// Walks Moly along the card by its --level-x: after the pointer while the update is ready, otherwise to
// her place in the state, from wherever she stood. Returns the way she walks, null while she stands.
// Frames are asked for only on her way.
export function useWalk(
  moly: RefObject<HTMLElement | null>,
  state: MolyCardState,
  asleep: boolean
): Heading | null {
  const place = useRef<number | null>(null)
  // Kept through a nap: the move that wakes her comes before the effect of waking.
  const pointerX = useRef<number | null>(null)
  const [heading, setHeading] = useState<Heading | null>(null)
  useLayoutEffect(() => {
    const card = moly.current?.closest<HTMLElement>('.update-card')
    if (!card || state === 'installed') return
    const still = reducedMotion()
    const speed = state === 'updating' ? RUN_PX_PER_S : WALK_PX_PER_S
    const findTarget = (): number => {
      const box = card.getBoundingClientRect()
      return state === 'ready' && !still && pointerX.current !== null
        ? placeUnder(pointerX.current, box)
        : homesOn(box.width)[state]
    }
    let target = findTarget()
    let at = place.current ?? target
    let frame: number | null = null
    let last: number | null = null

    const put = (x: number): void => {
      at = x
      place.current = x
      card.style.setProperty('--level-x', `${x.toFixed(1)}px`)
    }
    const turn = (): void => setHeading(at === target ? null : at < target ? 'right' : 'left')
    const stop = (): void => {
      if (frame !== null) cancelAnimationFrame(frame)
      frame = null
      last = null
    }
    const step = (now: number): void => {
      put(walkStep(at, target, now - (last ?? now), speed))
      last = now
      turn()
      if (at === target) stop()
      else frame = requestAnimationFrame(step)
    }
    const go = (): void => {
      if (asleep) return
      target = findTarget()
      if (still) put(target)
      if (frame !== null) return
      if (Math.abs(target - at) <= NEAR_PX) {
        setHeading(null)
        return
      }
      turn()
      if (!document.hidden) frame = requestAnimationFrame(step)
    }
    const follow = ({ clientX }: PointerEvent): void => {
      pointerX.current = clientX
      go()
    }
    const goHome = (): void => {
      pointerX.current = null
      go()
    }
    const onVisibility = (): void => (document.hidden ? stop() : go())

    put(at)
    go()
    const resize = new ResizeObserver(go)
    resize.observe(card)
    document.addEventListener('visibilitychange', onVisibility)
    card.addEventListener('pointermove', follow)
    card.addEventListener('pointerleave', goHome)
    return () => {
      stop()
      resize.disconnect()
      document.removeEventListener('visibilitychange', onVisibility)
      card.removeEventListener('pointermove', follow)
      card.removeEventListener('pointerleave', goHome)
    }
  }, [moly, state, asleep])
  return asleep ? null : heading
}
