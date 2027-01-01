import type { AgentTurn } from '../../shared/checkpoint'

interface Point {
  at: string
  id: string
}

type MaybePoint = { [K in keyof Point]: Point[K] | null }

const capturedIn = ({ startedAt, before, endedAt, after }: AgentTurn): MaybePoint[] => [
  { at: startedAt, id: before },
  { at: endedAt, id: after }
]

const inOrder = (points: MaybePoint[]): Point[] =>
  points
    .filter((point): point is Point => point.at !== null && point.id !== null)
    .sort((a, b) => a.at.localeCompare(b.at))

// The newest restore point of a task's records: a record saves its before when it opens, its after
// when it ends and its revertedTo when it is undone.
export function latestPoint(turns: readonly AgentTurn[]): string | null {
  const points = turns.flatMap((turn) => [
    ...capturedIn(turn),
    { at: turn.revertedAt, id: turn.revertedTo }
  ])
  return inOrder(points).at(-1)?.id ?? null
}

// The points nearest to a reply whose end was not saved: the files as it started and the first ones
// captured after it. A revertedTo is computed from an older point, so it says nothing about edits made
// since; a point of the same millisecond may be older than the reply's last edits.
export function pointsAround(
  { before, startedAt, endedAt }: AgentTurn,
  taskTurns: readonly AgentTurn[]
): { start: string | null; next: string | null } {
  const captured = inOrder(taskTurns.flatMap(capturedIn))
  return {
    start: before ?? captured.findLast(({ at }) => at <= startedAt)?.id ?? null,
    next: (endedAt !== null && captured.find(({ at }) => at > endedAt)?.id) || null
  }
}
