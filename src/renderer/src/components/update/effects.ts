import { reducedMotion } from '../../dom'

const LEAVE = { duration: 240, easing: 'ease-out', fill: 'forwards' } as const

// Fades Moly out before the answer reaches main, which gives up her scene: the whole card, or only
// her part of it when agent rows stay. A failed answer brings her back.
export async function leave(
  card: Element,
  alone: boolean,
  answer: () => Promise<unknown>
): Promise<void> {
  if (reducedMotion()) {
    await answer()
    return
  }
  // Her row must not move: a transform would make it the box its Close button is placed in.
  const animations = alone
    ? [card.animate({ opacity: 0, transform: 'translateY(14px)' }, LEAVE)]
    : Array.from(
        card.querySelectorAll('.update-behind, .update-strip, .update-over, .update-moly'),
        (part) => part.animate({ opacity: 0 }, LEAVE)
      )
  await Promise.all(animations.map(({ finished }) => finished))
  try {
    await answer()
  } finally {
    animations.forEach((animation) => animation.cancel())
  }
}
