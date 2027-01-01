import { expect, it } from 'vitest'
import { pointsAround } from '../../src/main/checkpoints/restore-span'
import type { AgentTurn } from '../../src/shared/checkpoint'

const at = (second: number): string => `2026-12-31T10:00:0${second}.000Z`

const turn = (id: string, fields: Partial<AgentTurn>): AgentTurn => ({
  id,
  taskId: 'task',
  sessionId: 'chat',
  frontend: false,
  startedAt: at(0),
  endedAt: null,
  before: null,
  after: null,
  files: [],
  tooMany: null,
  notCovered: [],
  overlap: [],
  alongside: [],
  reply: '',
  stopReason: null,
  error: null,
  revertedAt: null,
  revertedTo: null,
  restore: null,
  ...fields
})

it('a point saved in the millisecond the reply ended does not count as later', () => {
  const unsaved = turn('unsaved', { startedAt: at(1), endedAt: at(2), before: 'start' })
  const same = turn('same', { startedAt: at(2), before: 'same' })
  const later = turn('later', { startedAt: at(3), before: 'later' })
  expect(pointsAround(unsaved, [unsaved, same]).next).toBeNull()
  expect(pointsAround(unsaved, [unsaved, same, later]).next).toBe('later')
})

it('a reply with neither point starts from the nearest one before it', () => {
  const first = turn('first', { endedAt: at(1), before: 'first-before', after: 'first-after' })
  const unsaved = turn('unsaved', { startedAt: at(2), endedAt: at(3) })
  const next = turn('next', { startedAt: at(4), before: 'next-before' })
  expect(pointsAround(unsaved, [first, unsaved, next])).toEqual({
    start: 'first-after',
    next: 'next-before'
  })
})
