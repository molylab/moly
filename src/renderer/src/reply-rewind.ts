import { MAX_RECORDS_PER_SESSION, type AgentTurn } from '../../shared/checkpoint'
import { canFork, otherRunningSessions } from '../../shared/sessions'
import type { AgentKind, Session } from '../../shared/types'

export interface ReplyRef {
  turnId: string
  // The agent gave the reply the id a fork names.
  forkable: boolean
  createdAt?: string
  // The reply ends the chat's transcript.
  last: boolean
}

export interface RewindChat {
  id: string
  taskId: string
  agent: AgentKind
  status: Session['status']
  // The chat saves restore points: a chat in a task's worktree, not a planner or the orchestrator's home.
  recorded: boolean
}

export type NoPointReason =
  { why: 'failed'; message: string } | { why: 'dropped'; kept: number } | { why: 'none' }

export type RewindNote =
  | { kind: 'busy'; chats: string[] }
  | { kind: 'noPoint'; reason: NoPointReason }
  | { kind: 'undone' }

export interface Restored {
  restoreId: string
  files: number
  at: string
  // Undone replies of this chat after the one the banner sits under.
  later: number
}

export type Action = 'ready' | 'off'

export interface ReplyRewind {
  // null hides the action.
  restore: Action | null
  fork: Action | null
  files: number | null
  note: RewindNote | null
  restored: Restored | null
}

const HIDDEN: ReplyRewind = { restore: null, fork: null, files: null, note: null, restored: null }

// What the actions under one agent reply offer, and why one is off; null while the reply runs. A restore
// puts the files back to before the reply; a fork keeps the conversation up to and including it.
export function replyRewind(
  reply: ReplyRef,
  chat: RewindChat,
  sessions: readonly Pick<Session, 'id' | 'taskId' | 'name' | 'status'>[],
  taskTurns: readonly AgentTurn[]
): ReplyRewind | null {
  if (!chat.recorded) return HIDDEN
  const record = taskTurns.find((turn) => turn.id === reply.turnId && !turn.restore)
  const running = record ? record.endedAt === null : reply.last && chat.status === 'running'
  if (running) return null
  const fork: Action | null = !canFork(chat.agent) ? null : reply.forkable ? 'ready' : 'off'
  const restored = record ? restoredAt(record, chat.id, taskTurns) : null
  if (record?.revertedAt) return { ...HIDDEN, fork, note: { kind: 'undone' }, restored }
  if (!record?.before)
    return {
      ...HIDDEN,
      restore: 'off',
      fork,
      note: { kind: 'noPoint', reason: noPointReason(reply, chat.id, record, taskTurns) }
    }
  const files = record.tooMany ?? record.files.length
  const others = otherRunningSessions(sessions, chat.taskId, chat.id).map(({ name }) => name)
  if (others.length)
    return { ...HIDDEN, restore: 'off', fork, note: { kind: 'busy', chats: others }, restored }
  if (chat.status === 'running') return { ...HIDDEN, fork, restored }
  return { ...HIDDEN, restore: 'ready', fork, files, restored }
}

function noPointReason(
  reply: ReplyRef,
  chatId: string,
  record: AgentTurn | undefined,
  taskTurns: readonly AgentTurn[]
): NoPointReason {
  if (record?.error) return { why: 'failed', message: record.error }
  const own = taskTurns.filter(
    (turn) => turn.sessionId === chatId && !turn.frontend && !turn.restore
  )
  const oldest = own[0]?.startedAt
  return own.length >= MAX_RECORDS_PER_SESSION &&
    reply.createdAt !== undefined &&
    oldest !== undefined &&
    reply.createdAt < oldest
    ? { why: 'dropped', kept: MAX_RECORDS_PER_SESSION }
    : { why: 'none' }
}

// The banner of a restore that still holds sits under the earliest of this chat's replies it undid, or
// under the reply it went back to before when that one's own edits stayed.
function restoredAt(
  record: AgentTurn,
  chatId: string,
  taskTurns: readonly AgentTurn[]
): Restored | null {
  const concerns = ({ restore }: AgentTurn, id: string): boolean =>
    restore !== null && (restore.from === id || restore.covered.includes(id))
  const restore = taskTurns.find((turn) => turn.revertedAt === null && concerns(turn, record.id))
  if (!restore) return null
  const own = taskTurns
    .filter(({ id, sessionId }) => sessionId === chatId && concerns(restore, id))
    .sort((a, b) => a.startedAt.localeCompare(b.startedAt))
  if (own[0]?.id !== record.id) return null
  return {
    restoreId: restore.id,
    files: restore.files.length,
    at: restore.startedAt,
    later: own.length - 1
  }
}
