import { createHash, type Hash } from 'node:crypto'
import { lstat, readdir, realpath, rmdir, stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type {
  AiAccount,
  AppState,
  DeletionPreview,
  DeletionTarget,
  Project,
  Space,
  Task,
  TaskLoss
} from '../shared/types'
import { dropBrokenComparisons } from '../shared/comparison'
import { deletionProjects, deletionRefusal, deletionScope, deletionTasks } from '../shared/deletion'
import { porcelainPaths } from '../shared/git-paths'
import { messageOf } from '../shared/errors'
import { t } from '../renderer/src/strings/t'
import type { SessionManager, TaskLock } from './agents/session-manager'
import type { CompareTests } from './compare/tests'
import { byId } from '../shared/by-id'
import { linksIntoSet } from './config/own-set'
import type { Platform } from '../shared/platform'
import { removeFolder } from './busy-file'
import { recordExit } from './exit-log'
import { removeSpacePartition } from './space-partitions'
import { exists, fileFailed, hasCode, isHeld, unlessCode } from './errno'
import { branchTip, git, gitBytes, gitFailureReason, listWorktrees } from './git'
import { paths } from './paths'
import type { StateStore } from './store'
import type { ProjectSecrets } from './secrets/project-secrets'
import { below, isPlainName } from './path-check'
import { splitLines } from '../shared/lines'
import { removeWorktreeFolder } from './orchestrator/project-setup'
import { unlinkShared } from './shared-link'

interface DeletionDeps {
  store: Pick<StateStore, 'get' | 'update'>
  sessions: Pick<SessionManager, 'lockTask'>
  gitEnv: (projectId: string) => Promise<NodeJS.ProcessEnv>
  platform: Platform
}

const branchRef = (task: Task): string => `refs/heads/${task.branch}`

// Other stat failures count as present, so the git step that follows reports them.
async function repoGone(repoPath: string): Promise<boolean> {
  try {
    return !(await stat(repoPath)).isDirectory()
  } catch (error) {
    return hasCode(error, 'ENOENT') || hasCode(error, 'ENOTDIR')
  }
}

async function repoFailureReason(repoPath: string, error: unknown): Promise<string> {
  return (await repoGone(repoPath))
    ? t('errors.delete.repoMissing', { path: repoPath })
    : gitFailureReason(error)
}

interface CheckedTask {
  loss?: TaskLoss
  revision: string
}

// Git reports a dirty submodule as one directory. Orphans have no index, so walk only the
// folder Moly would remove. Use lstat to leave symlink targets alone.
async function hashPath(hash: Hash, path: string, env?: NodeJS.ProcessEnv): Promise<void> {
  const info = await unlessCode(['ENOENT', 'ENOTDIR'], null, lstat(path, { bigint: true }))
  hash.update(path + '\0')
  hash.update(
    info ? `${info.ino}:${info.size}:${info.mtimeNs}:${info.ctimeNs}:${info.mode}\0` : '-\0'
  )
  if (!info?.isDirectory()) return
  if (env && (await exists(join(path, '.git')))) {
    await worktreeChanges(hash, path, env)
  } else {
    for (const name of (await readdir(path)).sort()) await hashPath(hash, join(path, name))
  }
}

async function worktreeChanges(
  hash: Hash,
  path: string,
  env: NodeJS.ProcessEnv
): Promise<{ head: string; uncommitted: number }> {
  const head = (await git(path, ['rev-parse', '--revs-only', 'HEAD'], env)).trim()
  const status = await git(
    path,
    [
      '--no-optional-locks',
      'status',
      '--porcelain',
      '-z',
      '--untracked-files=all',
      '--ignore-submodules=none'
    ],
    env
  )
  const files = porcelainPaths(status)
  hash.update(head + '\0').update(status)
  if (files.length) {
    // The raw cached diff omits the individual stages of an unresolved merge.
    hash.update(await gitBytes(path, ['ls-files', '--stage', '-z'], env))
    for (const file of files) await hashPath(hash, join(path, file), env)
  }
  return { head, uncommitted: files.length }
}

async function taskLoss(
  repoPath: string,
  task: Task,
  deleted: ReadonlySet<string>,
  env: NodeJS.ProcessEnv
): Promise<CheckedTask> {
  const worktree = await unlessCode('ENOENT', null, realpath(task.worktreePath))
  const hash = createHash('sha256').update(JSON.stringify(worktree))
  const { head, uncommitted } = worktree
    ? await worktreeChanges(hash, worktree, env)
    : { head: '', uncommitted: 0 }
  // A detached HEAD can hold commits beyond the task branch. Compare the actual commits at risk.
  const refs = splitLines(
    await git(
      repoPath,
      [
        'for-each-ref',
        '--format=%(refname) %(objectname)',
        'refs/heads',
        'refs/tags',
        'refs/remotes'
      ],
      env
    )
  )
    .filter(Boolean)
    .map((line) => line.split(' '))
  const tip = refs.find(([name]) => name === branchRef(task))?.[1] ?? ''
  const tips = [tip, head].filter(Boolean)
  const input = refs
    .filter(([name]) => !deleted.has(name))
    .map(([, object]) => `^${object}\n`)
    .join('')
  const lost = tips.length
    ? (await gitBytes(repoPath, ['rev-list', ...tips, '--stdin'], env, input)).toString()
    : ''
  const commits = splitLines(lost).filter(Boolean)
  const loss: TaskLoss = { taskId: task.id, uncommitted, commits: commits.length }
  if (head !== tip && commits.includes(head)) loss.detached = true
  return {
    loss,
    revision: hash.update(tip).update(lost).digest('hex')
  }
}

export async function deletionPreview(
  d: DeletionDeps,
  target: DeletionTarget
): Promise<DeletionPreview> {
  const state = d.store.get()
  const tasks = deletionTasks(state, target)
  const projectIds = new Set([
    ...deletionProjects(state, target).map(({ id }) => id),
    ...tasks.map(({ projectId }) => projectId)
  ])
  const projects = state.projects.filter(({ id }) => projectIds.has(id))
  const gone = await Promise.all(projects.map(({ repoPath }) => repoGone(repoPath)))
  const missingRepos = projects.filter((_, index) => gone[index]).map(({ id }) => id)
  const deleted = new Set(tasks.map(branchRef))
  const checked = await Promise.all(
    tasks.map(async (task): Promise<CheckedTask> => {
      try {
        const project = byId(state.projects, task.projectId, 'project')
        if (missingRepos.includes(project.id)) {
          const path = await orphanWorktree(state, task, project)
          const hash = createHash('sha256')
          if (path) await hashPath(hash, path)
          return { revision: hash.digest('hex') }
        }
        return await taskLoss(project.repoPath, task, deleted, await d.gitEnv(task.projectId))
      } catch (error) {
        return { loss: { taskId: task.id, error: gitFailureReason(error) }, revision: '' }
      }
    })
  )
  const revision = createHash('sha256')
    .update(JSON.stringify([deletionScope(state, target), missingRepos, checked]))
    .digest('hex')
  return { revision, losses: checked.flatMap(({ loss }) => loss ?? []), missingRepos }
}

const worktreeFailed = (task: Task, message: string, cause: unknown): Error =>
  new Error(
    t('errors.delete.worktreeFailed', { task: task.title, path: task.worktreePath, message }),
    {
      cause
    }
  )

// Every task is locked before anything is deleted, so one busy task refuses the whole deletion.
function lockAll(d: DeletionDeps, tasks: Task[]): Array<[Task, TaskLock]> {
  const locks: Array<[Task, TaskLock]> = []
  for (const task of tasks) {
    try {
      locks.push([
        task,
        d.sessions.lockTask(task.id, 'errors.delete.inProgress', { removesSessions: true })
      ])
    } catch (error) {
      for (const [, lock] of locks) lock.unlock()
      throw new Error(t('errors.delete.refused', { task: task.title, reason: messageOf(error) }), {
        cause: error
      })
    }
  }
  return locks
}

// A file Windows holds is named with the program holding it; any other failure keeps its own words.
const removalMessage = (path: string, error: unknown, platform: Platform): string =>
  messageOf(isHeld(error, platform) ? fileFailed(path, error, platform) : error)

// Only a folder git lists as a linked worktree of the project is deleted; a missing one is pruned.
async function removeWorktree(
  repoPath: string,
  task: Task,
  env: NodeJS.ProcessEnv,
  platform: Platform
): Promise<void> {
  const guard = <T>(work: Promise<T>): Promise<T> =>
    work.catch(async (error: unknown) => {
      throw worktreeFailed(task, await repoFailureReason(repoPath, error), error)
    })
  const path = await unlessCode('ENOENT', null, realpath(task.worktreePath))
  if (path === null) {
    await guard(git(repoPath, ['worktree', 'prune'], env))
    return
  }
  const [, ...linked] = await guard(listWorktrees(repoPath, env))
  const linkedPaths = await Promise.all(
    linked.map(
      async ({ worktreePath }) =>
        (await unlessCode('ENOENT', null, realpath(worktreePath))) ?? worktreePath
    )
  )
  if (!linkedPaths.includes(path))
    throw new Error(
      t('errors.delete.notWorktree', { path: task.worktreePath, repo: repoPath, task: task.title })
    )
  try {
    await removeWorktreeFolder(repoPath, path, ['--force', '--force'], env)
  } catch (gitError) {
    const gitFailed = async (): Promise<Error> =>
      worktreeFailed(task, await repoFailureReason(repoPath, gitError), gitError)
    if (platform !== 'windows' || !(await exists(path))) throw await gitFailed()
    // Git stops at a file Windows holds open and cannot be told to wait; the folder was proven above
    // to be this project's linked worktree, so it is removed directly and git's record pruned.
    try {
      await removeFolder(path, { platform })
    } catch (error) {
      if (!isHeld(error, platform)) throw await gitFailed()
      throw worktreeFailed(task, fileFailed(path, error, platform).message, error)
    }
    await guard(git(repoPath, ['worktree', 'prune'], env))
  }
}

// Without its repository a worktree holds nothing git can recover. Only a folder where Moly Lab
// creates this project's worktrees (<root>/<space slug>/<project slug>/<name>) goes, so a path
// pointing higher up never takes sibling worktrees with it.
async function orphanWorktree(
  state: AppState,
  task: Task,
  project: Project
): Promise<string | null> {
  const space = byId(state.spaces, project.spaceId, 'space')
  const path = await unlessCode('ENOENT', null, realpath(task.worktreePath))
  const root = await unlessCode('ENOENT', null, realpath(paths.worktreeRoot()))
  if (path === null || root === null || !below(path, root)) return null
  return dirname(path) === join(root, space.slug, project.slug) ? path : null
}

async function deleteLocked(d: DeletionDeps, task: Task, lock: TaskLock): Promise<void> {
  try {
    await lock.removeSessions()
  } catch (error) {
    throw new Error(
      t('errors.delete.sessionsFailed', { task: task.title, message: messageOf(error) }),
      { cause: error }
    )
  }
  const state = d.store.get()
  const project = byId(state.projects, task.projectId, 'project')
  const { repoPath } = project
  if (await repoGone(repoPath)) {
    const path = await orphanWorktree(state, task, project)
    if (path) {
      try {
        await removeFolder(path, { platform: d.platform })
      } catch (error) {
        throw worktreeFailed(task, removalMessage(path, error, d.platform), error)
      }
    }
    await lock.forget()
    return
  }
  const env = await d.gitEnv(task.projectId)
  await removeWorktree(repoPath, task, env, d.platform)
  // Without its worktree the task cannot run again, so it is dropped even if its branch stays.
  try {
    if ((await branchTip(repoPath, task.branch, env)) !== '')
      await git(repoPath, ['branch', '-D', task.branch], env)
  } catch (error) {
    throw new Error(
      t('errors.delete.branchKept', {
        task: task.title,
        branch: task.branch,
        message: await repoFailureReason(repoPath, error)
      }),
      { cause: error }
    )
  } finally {
    await lock.forget()
  }
}

function assertNotGrown(state: AppState, projects: Project[]): void {
  const grown = projects.find(({ id }) => state.tasks.some((task) => task.projectId === id))
  if (grown) throw new Error(t('errors.delete.addedDuring', { name: grown.name }))
}

function dropProjects(d: DeletionDeps, projects: Project[]): void {
  const ids = new Set(projects.map(({ id }) => id))
  d.store.update((draft) => {
    assertNotGrown(draft, projects)
    draft.projects = draft.projects.filter(({ id }) => !ids.has(id))
    dropBrokenComparisons(draft)
  })
}

function assertSpaceEmpty(state: AppState, spaceId: string): void {
  const space = byId(state.spaces, spaceId, 'space')
  const refusal = deletionRefusal(state, { kind: 'space', id: spaceId })
  if (refusal) throw new Error(refusal)
  if (state.projects.some((project) => project.spaceId === spaceId))
    throw new Error(t('errors.delete.addedDuring', { name: space.name }))
}

// Accounts keep their folders; only the links an Own-config launch placed into this space's set go.
async function unlinkAccounts(accounts: AiAccount[], ownConfigDir: string | null): Promise<void> {
  if (ownConfigDir === null) return
  for (const account of accounts) {
    try {
      for (const name of await unlessCode('ENOENT', [], linksIntoSet(account, ownConfigDir)))
        await unlinkShared(join(account.configDir, name))
    } catch (error) {
      throw new Error(
        t('errors.delete.linkFailed', { account: account.label, message: messageOf(error) }),
        { cause: error }
      )
    }
  }
}

const folderFailed = (path: string, error: unknown, platform: Platform): Error =>
  new Error(
    t('errors.delete.folderFailed', {
      path,
      message: removalMessage(path, error, platform)
    }),
    { cause: error }
  )

// rmdir deletes only an empty folder, so anything left inside stays with its folder.
async function removeIfEmpty(path: string, platform: Platform): Promise<void> {
  try {
    await rmdir(path)
  } catch (error) {
    if (!['ENOENT', 'ENOTEMPTY', 'EEXIST', 'ENOTDIR'].some((code) => hasCode(error, code)))
      throw folderFailed(path, error, platform)
  }
}

// The strict home and own config are named by the space id under Moly's own home and go whole;
// history stays with the accounts. Worktree folders named by the space's slug go only when empty.
async function removeSpaceFolders(space: Space, platform: Platform): Promise<void> {
  if (!isPlainName(space.id)) throw new Error(t('errors.unknown.space', { id: space.id }))
  for (const path of [paths.strictHome(space.id), paths.spaceConfigRoot(space.id)]) {
    try {
      await removeFolder(path, { platform })
    } catch (error) {
      throw folderFailed(path, error, platform)
    }
  }
  const history = paths.spaceHistoryBase(space.id)
  const empties = [history, dirname(history)]
  if (isPlainName(space.slug)) {
    const worktrees = join(paths.worktreeRoot(), space.slug)
    const children = await readdir(worktrees).catch((error: unknown) => {
      if (hasCode(error, 'ENOENT') || hasCode(error, 'ENOTDIR')) return []
      throw folderFailed(worktrees, error, platform)
    })
    empties.unshift(...children.map((name) => join(worktrees, name)), worktrees)
  }
  for (const path of empties) await removeIfEmpty(path, platform)
}

async function deleteSpace(d: DeletionDeps, spaceId: string): Promise<void> {
  const state = d.store.get()
  assertSpaceEmpty(state, spaceId)
  const space = byId(state.spaces, spaceId, 'space')
  await unlinkAccounts(state.aiAccounts, space.ownConfigDir)
  await removeSpaceFolders(space, d.platform)
  d.store.update((draft) => {
    assertSpaceEmpty(draft, spaceId)
    draft.spaces = draft.spaces.filter(({ id }) => id !== spaceId)
    draft.outsideApps.connections = draft.outsideApps.connections.filter(
      (connection) => connection.spaceId !== spaceId
    )
  })
  // Electron can hold the folder of a session this run opened; the next start's sweep removes it.
  await removeSpacePartition(spaceId, d.platform).catch((error: unknown) => {
    recordExit(`Could not delete the browser data of space ${spaceId}`, error)
  })
}

function assertTarget(state: AppState, target: DeletionTarget): void {
  const items = { task: state.tasks, project: state.projects, space: state.spaces }[target.kind]
  byId<{ id: string }>(items, target.id, target.kind)
  const refusal = deletionRefusal(state, target)
  if (refusal) throw new Error(refusal)
}

let deleting = false

export async function deleteTarget(
  d: DeletionDeps & {
    secrets: Pick<ProjectSecrets, 'forgetProjects'>
    tests: Pick<CompareTests, 'keepOutOf'>
  },
  target: DeletionTarget,
  revision: string
): Promise<'deleted' | 'changed'> {
  const state = d.store.get()
  assertTarget(state, target)
  if (deleting) throw new Error(t('errors.delete.another'))
  deleting = true
  let locks: Array<[Task, TaskLock]> = []
  try {
    const tasks = deletionTasks(state, target)
    locks = lockAll(d, tasks)
    let changed = false
    await d.tests.keepOutOf(
      tasks.map(({ id }) => id),
      async () => {
        // Comparison tests may write files while stopping. Recheck before removing any session.
        const checked = await deletionPreview(d, target)
        const current = d.store.get()
        assertTarget(current, target)
        if (
          checked.revision !== revision ||
          deletionScope(current, target) !== deletionScope(state, target)
        ) {
          changed = true
          return
        }
        // Two matching Git failures do not establish that the worktree is unchanged.
        const failed = checked.losses.find((loss) => 'error' in loss)
        if (failed) throw new Error(t('delete.previewFailed', { message: failed.error }))
        for (const [task, lock] of locks) await deleteLocked(d, task, lock)
      }
    )
    if (changed) return 'changed'
    if (target.kind === 'task') return 'deleted'
    const projects = deletionProjects(state, target)
    // Checked before any value is deleted, so a project that already gained a task keeps its secrets.
    assertNotGrown(d.store.get(), projects)
    await d.secrets.forgetProjects(new Set(projects.map(({ id }) => id)), () =>
      dropProjects(d, projects)
    )
    if (target.kind === 'space') await deleteSpace(d, target.id)
    return 'deleted'
  } finally {
    for (const [, lock] of locks) lock.unlock()
    deleting = false
  }
}
