import type { MolyCardState } from '../../../../shared/update-scenes'

const EDGE_PX = 40

// Where Moly's middle belongs, from the card's left edge. While updating it is the middle of
// .level-block, which level.css places from the right edge. Once installed, level.css places her too.
export function homesOn(width: number): Record<Exclude<MolyCardState, 'installed'>, number> {
  return { ready: 92, updating: width - 92, failed: 126 }
}

// Where Moly is after walking for the time passed, never past the target.
export function walkStep(
  place: number,
  target: number,
  elapsedMs: number,
  pxPerSecond: number
): number {
  const offset = target - place
  const reach = (pxPerSecond * elapsedMs) / 1000
  return Math.abs(offset) <= reach ? target : place + Math.sign(offset) * reach
}

// Kept off the card's edges, so she never hangs over them.
export function placeUnder(clientX: number, card: { left: number; width: number }): number {
  return Math.max(EDGE_PX, Math.min(card.width - EDGE_PX, clientX - card.left))
}
