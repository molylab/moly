export type FileState =
  { type: 'file'; mode: number; blob: string } | { type: 'symlink'; target: string }

export interface FileChange {
  path: string
  before: FileState | null
  after: FileState | null
}

export const RESTORE_POINTS = ['before', 'after'] as const
export type RestorePoint = (typeof RESTORE_POINTS)[number]

// Marks a record that put the worktree's files back to a point around an earlier record.
export interface FileRestore {
  // The reply the files went back to before; null when they went back to after a reply, and in
  // records of versions up to 0.1.8.
  from: string | null
  // Records whose changes the restore undid; it set their revertedAt and an undo clears it.
  covered: string[]
  // The task's chats when the restore ran, and those of them still to be told of it, or of its undo.
  chats: string[]
  untold: string[]
}

// A reply a restore leaves as it is, because no restore point holds its edits.
export interface KeptReply {
  // Its first line; empty when it has no text.
  reply: string
  startedAt: string
  // Label of its chat when that is not the chat of the chosen reply.
  chat: string | null
}

export interface RestorePreview {
  files: FileChange[]
  conflicts: string[]
  // Labels of the other chats whose changes the restore also undoes.
  chats: string[]
  kept: KeptReply[]
}

export const MAX_TURN_FILES = 200
export const MAX_RECORDS_PER_SESSION = 30

// A restore point pair around one reply of a chat; prompts sent while it is open join it.
export interface AgentTurn {
  // The chat's turnId of the reply that opened the record.
  id: string
  taskId: string
  sessionId: string
  // Opened for frontend work: the Replies list and frontend rules only see these.
  frontend: boolean
  startedAt: string
  endedAt: string | null
  // Manifest ids in the task's checkpoint directory; no `before` when saving it failed, with `error` saying why.
  before: string | null
  after: string | null
  files: FileChange[]
  tooMany: number | null
  notCovered: string[]
  // Labels of the sessions that wrote to the task while it held the task's writes.
  overlap: string[]
  // Labels of the other chats of the task that worked while the record was open.
  alongside: string[]
  reply: string
  stopReason: string | null
  error: string | null
  revertedAt: string | null
  // Manifest of the files right after this record was undone.
  revertedTo: string | null
  restore: FileRestore | null
}
