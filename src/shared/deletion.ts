import { t } from '../renderer/src/strings/t'
import type { AppState, DeletionTarget, Project, Task } from './types'

export function deletionProjects(state: AppState, target: DeletionTarget): Project[] {
  if (target.kind === 'project') return state.projects.filter(({ id }) => id === target.id)
  if (target.kind === 'space') return state.projects.filter(({ spaceId }) => spaceId === target.id)
  return []
}

export function deletionTasks(state: AppState, target: DeletionTarget): Task[] {
  if (target.kind === 'task') return state.tasks.filter(({ id }) => id === target.id)
  const projects = new Set(deletionProjects(state, target).map(({ id }) => id))
  return state.tasks.filter(({ projectId }) => projects.has(projectId))
}

// Include empty projects and tasks whose repository is missing. Neither has a loss entry.
export function deletionScope(state: AppState, target: DeletionTarget): string {
  const tasks = deletionTasks(state, target)
  const projects =
    target.kind === 'task'
      ? state.projects.filter(({ id }) => id === tasks[0]?.projectId)
      : deletionProjects(state, target)
  return JSON.stringify([
    target.kind,
    target.id,
    projects.map(({ id, spaceId, repoPath }) => [id, spaceId, repoPath]),
    tasks.map(({ id, projectId, worktreePath, branch }) => [id, projectId, worktreePath, branch])
  ])
}

export function deletionRefusal(state: AppState, target: DeletionTarget): string | null {
  return target.kind === 'space' && state.spaces.length <= 1 ? t('delete.lastSpace') : null
}
