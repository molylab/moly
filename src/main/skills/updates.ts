import { messageOf } from '../../shared/errors'
import { mkdir, mkdtemp, readFile, lstat, rename, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type {
  SkillSource,
  SkillActivityActor,
  SkillUpdate,
  SkillUpdatesSnapshot,
  SkillRefreshResult,
  SkillUpdateResult,
  MolyApi
} from '../../shared/types'
import { t } from '../../renderer/src/strings/t'
import { paths } from '../paths'
import { platform } from '../platform'
import { cpTree } from '../config/fs-safe'
import { SKIPPED_DIRS } from '../config/readers/skills'
import { appendSkillActivity } from './activity'
import {
  lastGiven,
  libraryEntry,
  libraryFolder,
  readLibraryIndex,
  writeLibraryIndex,
  recordSkillPlacement,
  type LibraryEntry
} from './library-index'
import { hashSkillFolder } from './content-hash'
import { compareSkillFolders } from './edited-copies'
import { refreshSkill, trash, untrash, validateSkillName } from './placement'
import { removeTree, withTempDir, writableFolders } from './tree'
import { unlessCode } from '../errno'
import { classifyPlacement, placementPath, SKILL_NAME_PATTERN } from './placement-state'
import { readSkillMeta } from './skill-meta'
import {
  runGit,
  skillGitEnv,
  parseSkillGitUrl,
  skillGitErrorKey,
  remoteVersion,
  withGitSkills,
  type GitSkillRunner
} from './sources/git'
import { writeAtomically } from '../atomic-write'

const UPDATE_RECORD_FILE = 'skill-name'

function hasUpdateSource(
  source: SkillSource
): source is Extract<SkillSource, { kind: 'git' | 'folder' }> {
  return source.kind === 'git' || source.kind === 'folder'
}

function isChanged(entry: LibraryEntry, current: string, offered: string): boolean {
  return current !== lastGiven(entry) && current !== offered
}

async function markdown(folder: string): Promise<string> {
  const read = await readSkillMeta(folder)
  if (!read.ok) throw new Error(read.error)
  return read.text
}

export function skillUpdates(
  library: string,
  targets: () => string[],
  env: () => Promise<NodeJS.ProcessEnv>,
  onChange: (snapshot: SkillUpdatesSnapshot) => void,
  run: GitSkillRunner = runGit,
  signal?: AbortSignal,
  onLibraryChange?: (name: string, actor: SkillActivityActor) => Promise<void>
): Pick<
  MolyApi,
  'readSkillUpdates' | 'checkSkillUpdates' | 'updateSkill' | 'refreshSkill' | 'setSkillUpdateMode'
> & {
  forget(names: readonly string[]): void
  librarySaved(name: string): Promise<void>
  forgetRemoved(names: readonly string[]): void
  reset(): void
} {
  const idle = (): Omit<SkillUpdatesSnapshot, 'mode'> => ({
    lastCheck: null,
    checking: false,
    updates: [],
    errors: [],
    results: {},
    autoUpdated: []
  })
  const snapshot: SkillUpdatesSnapshot = { mode: 'notify', ...idle() }
  async function withSource<T>(
    source: Extract<SkillSource, { kind: 'git' | 'folder' }>,
    work: (folder: string, source: SkillSource) => Promise<T>
  ): Promise<T> {
    async function copy(folder: string, fresh: SkillSource): Promise<T> {
      return withTempDir(tmpdir(), 'moly-skill-check-', async (temp) => {
        const path = join(temp, 'skill')
        const result = await cpTree(folder, path, (name) => SKIPPED_DIRS.has(name))
        if (result.skipped.length)
          throw new Error(t('skills.updateSkipped', { paths: result.skipped.join(', ') }))
        await writableFolders(path)
        return work(path, fresh)
      })
    }
    if (source.kind === 'folder') {
      if ((await unlessCode('ENOENT', null, lstat(source.path))) === null)
        throw new Error(t('skills.updateSourceMissing', { path: source.path }))
      return copy(source.path, source)
    }
    return withGitSkills(source, await env(), copy, run, signal)
  }
  async function recoverUpdates(): Promise<void> {
    const stages = await unlessCode('ENOENT', [], readdir(library, { withFileTypes: true }))
    const index = await readLibraryIndex(library)
    for (const stage of stages) {
      if (!stage.isDirectory() || !stage.name.startsWith('.update-')) continue
      const path = join(library, stage.name)
      const contents = await readdir(path, { withFileTypes: true })
      if (
        !contents.some(
          (entry) => entry.isDirectory() && (entry.name === 'previous' || entry.name === 'next')
        )
      ) {
        await removeTree(path)
        continue
      }
      const record = join(path, UPDATE_RECORD_FILE)
      const recordInfo = await unlessCode('ENOENT', null, lstat(record))
      const name = recordInfo?.isFile() ? await readFile(record, 'utf8') : ''
      const destination = join(library, name)
      if (!SKILL_NAME_PATTERN.test(name) || !Object.hasOwn(index.skills, name))
        throw new Error(t('skills.updateStageUnknown', { path }))
      for (const version of ['previous', 'next']) {
        const folder = join(path, version)
        const info = await unlessCode('ENOENT', null, lstat(folder))
        if (!info?.isDirectory()) continue
        if ((await unlessCode('ENOENT', null, lstat(destination))) === null) {
          const entry = index.skills[name]
          const hash = await hashSkillFolder(folder)
          if (version === 'next') entry.sourceHash = hash
          else if (hash !== entry.hash) entry.sourceHash ??= entry.hash
          entry.hash = hash
          await writeLibraryIndex(library, index)
          await rename(folder, destination)
        } else if (
          version === 'previous' &&
          (await hashSkillFolder(destination)) !== index.skills[name].hash &&
          (await hashSkillFolder(folder)) === index.skills[name].hash
        ) {
          await removeTree(destination)
          await rename(folder, destination)
        }
        break
      }
      await removeTree(path)
    }
  }
  async function read(): Promise<SkillUpdatesSnapshot> {
    snapshot.mode = (await readLibraryIndex(library)).updateMode ?? 'notify'
    return snapshot
  }
  async function refreshCopies(name: string, entry: LibraryEntry): Promise<SkillRefreshResult> {
    const dirs = targets()
    const result = await refreshSkill(library, name, dirs)
    for (const dir of entry.placements ?? []) {
      if (!dirs.includes(dir)) continue
      let path = join(dir, name)
      try {
        path = await placementPath(dir, name)
        if (result.failed.some((item) => item.path === path || item.path === dir)) continue
        if ((await unlessCode('ENOENT', null, lstat(path))) === null) {
          if ((await unlessCode('ENOENT', null, lstat(dir))) === null)
            result.failed.push({ path, message: t('skills.placementMissing', { path }) })
          else await recordSkillPlacement(library, name, dir, false)
        }
      } catch (error) {
        result.failed.push({ path, message: messageOf(error) })
      }
    }
    snapshot.results[name] = result
    return result
  }
  async function refresh(name: string): Promise<SkillRefreshResult> {
    try {
      validateSkillName(name)
      await recoverUpdates()
      const result = await refreshCopies(name, libraryEntry(await readLibraryIndex(library), name))
      if (!result.failed.length) delete snapshot.results[name]
      if (result.updated) await appendSkillActivity(library, name, 'updated')
      return result
    } finally {
      onChange(snapshot)
    }
  }
  async function update(
    name: string,
    replaceWith?: string,
    who: SkillActivityActor = 'user'
  ): Promise<SkillUpdateResult> {
    try {
      validateSkillName(name)
      await recoverUpdates()
      const pending = snapshot.updates.find((item) => item.name === name)
      const index = await readLibraryIndex(library)
      const entry = libraryEntry(index, name)
      if (replaceWith !== undefined && pending?.newVersion !== replaceWith)
        throw new Error(t('skills.updateSourceChanged'))
      let trashed: string | undefined
      if (pending && hasUpdateSource(entry.source)) {
        const home = await libraryFolder(library, name)
        const outcome = await withSource(entry.source, async (folder, source) => {
          await mkdir(library, { recursive: true })
          const stage = await mkdtemp(join(library, '.update-'))
          const next = join(stage, 'next')
          let preserveStage = false
          try {
            await writeAtomically(join(stage, UPDATE_RECORD_FILE), name)
            await cpTree(folder, next, (name) => SKIPPED_DIRS.has(name))
            await writableFolders(next)
            const meta = await readSkillMeta(next)
            if (!meta.ok) throw new Error(meta.error)
            if (meta.name !== name) throw new Error(t('skills.updateNameChanged'))
            const hash = await hashSkillFolder(next)
            if ((source.kind === 'git' ? source.commit : hash) !== pending.newVersion)
              throw new Error(t('skills.updateSourceChanged'))
            const changed = isChanged(entry, await hashSkillFolder(home), hash)
            if (changed && replaceWith === undefined) {
              pending.changed = true
              return { differences: await compareSkillFolders(next, home) }
            }
            signal?.throwIfAborted()
            const keep = changed || entry.sourceHash === undefined
            const previous = keep ? await trash(home, library) : join(stage, 'previous')
            if (!keep) await rename(home, previous)
            try {
              await rename(next, home)
              index.skills[name] = { ...entry, hash, sourceHash: hash, source }
              await writeLibraryIndex(library, index)
            } catch (error) {
              try {
                await removeTree(home)
                await (keep ? untrash(previous, home) : rename(previous, home))
              } catch (restoreError) {
                preserveStage = true
                throw new Error(
                  t('skills.updateRollback', {
                    path: previous,
                    reason: messageOf(restoreError)
                  }),
                  { cause: restoreError }
                )
              }
              throw error
            }
            return { trashed: keep ? previous : undefined }
          } finally {
            if (!preserveStage) await removeTree(stage)
          }
        })
        if (outcome.differences)
          return { updated: 0, edited: [], failed: [], differences: outcome.differences }
        trashed = outcome.trashed
        snapshot.updates = snapshot.updates.filter((item) => item.name !== name)
      }
      try {
        const result = await refreshCopies(name, entry)
        const sourced = pending && hasUpdateSource(entry.source)
        if (sourced) await onLibraryChange?.(name, who)
        if (sourced || result.updated) await appendSkillActivity(library, name, 'updated', who)
        return { ...result, trashed }
      } catch (error) {
        if (trashed === undefined) throw error
        throw new Error(`${messageOf(error)}\n${t('skills.replacedChanged', { path: trashed })}`, {
          cause: error
        })
      }
    } finally {
      onChange(snapshot)
    }
  }

  function forget(names: readonly string[]): void {
    for (const name of names) delete snapshot.results[name]
    onChange(snapshot)
  }

  return {
    forgetRemoved: (names) => {
      snapshot.updates = snapshot.updates.filter((item) => !names.includes(item.name))
      snapshot.errors = snapshot.errors.filter((item) => !names.includes(item.name))
      snapshot.autoUpdated = snapshot.autoUpdated.filter((name) => !names.includes(name))
      forget(names)
    },
    reset: () => {
      Object.assign(snapshot, idle())
      onChange(snapshot)
    },
    forget,
    librarySaved: async (name) => {
      const pending = snapshot.updates.find((item) => item.name === name)
      if (!pending) return
      const entry = libraryEntry(await readLibraryIndex(library), name)
      pending.changed = entry.hash !== lastGiven(entry)
      onChange(snapshot)
    },
    readSkillUpdates: read,
    setSkillUpdateMode: async (mode) => {
      const index = await readLibraryIndex(library)
      index.updateMode = mode
      await writeLibraryIndex(library, index)
      await read()
      onChange(snapshot)
      return snapshot
    },
    updateSkill: update,
    refreshSkill: refresh,
    checkSkillUpdates: async () => {
      snapshot.checking = true
      snapshot.results = {}
      snapshot.autoUpdated = []
      snapshot.errors = []
      snapshot.updates = []
      onChange(snapshot)
      try {
        await recoverUpdates()
        const index = await readLibraryIndex(library)
        snapshot.mode = index.updateMode ?? 'notify'
        let placementsChanged = false
        const dirs = targets()
        for (const [name, entry] of Object.entries(index.skills)) {
          validateSkillName(name)
          const known = new Set((entry.placements ?? []).filter((dir) => dirs.includes(dir)))
          for (const dir of dirs) {
            try {
              const state = await classifyPlacement(dir, name, entry.hash)
              if (state === 'current' || state === 'outdated' || state === 'edited') known.add(dir)
              else if (await unlessCode('ENOENT', null, lstat(dir))) known.delete(dir)
            } catch (error) {
              snapshot.errors.push({ name, message: messageOf(error) })
            }
          }
          const placements = [...known].sort()
          if (JSON.stringify(placements) !== JSON.stringify(entry.placements ?? [])) {
            entry.placements = placements
            placementsChanged = true
          }
        }
        if (placementsChanged) await writeLibraryIndex(library, index)
        for (const [name, entry] of Object.entries(index.skills)) {
          try {
            signal?.throwIfAborted()
            if (!hasUpdateSource(entry.source)) continue
            const source = entry.source
            const given = lastGiven(entry)
            let version: string
            if (source.kind === 'git') {
              parseSkillGitUrl(source.url)
              const ref = source.ref
              let remote: string
              try {
                remote = await run(
                  [
                    'ls-remote',
                    '--',
                    source.url,
                    ...(ref
                      ? [`refs/heads/${ref}`, `refs/tags/${ref}`, `refs/tags/${ref}^{}`]
                      : ['HEAD'])
                  ],
                  {
                    cwd: library,
                    env: skillGitEnv(await env(), platform, paths.noPrompt()),
                    timeout: 60000,
                    signal
                  }
                )
              } catch (error) {
                // eslint-disable-next-line preserve-caught-error -- Git failures can contain credentials.
                throw new Error(t(skillGitErrorKey(error)))
              }
              const found = remoteVersion(remote, ref)
              if (found === null) throw new Error(t('skills.gitTreeRefMissing', { ref }))
              version = found
              if (version === source.commit) continue
            } else {
              version = await withSource(source, (folder) => hashSkillFolder(folder))
              if (version === given) continue
            }
            const home = join(library, name)
            const before = await markdown(home)
            const offered = await withSource(source, async (folder, fresh) => {
              if (fresh.kind === 'git' && fresh.commit !== version)
                throw new Error(t('skills.updateSourceChanged'))
              return { after: await markdown(folder), hash: await hashSkillFolder(folder) }
            })
            const changed = isChanged(entry, await hashSkillFolder(home), offered.hash)
            if (changed && offered.hash === given) continue
            const item: SkillUpdate = {
              name,
              kind: source.kind,
              oldVersion: source.kind === 'git' ? source.commit : given,
              newVersion: version,
              before,
              after: offered.after,
              changed
            }
            snapshot.updates.push(item)
            signal?.throwIfAborted()
            if (snapshot.mode === 'auto' && !changed) {
              await update(name, undefined, 'auto-update')
              if (!snapshot.updates.includes(item)) snapshot.autoUpdated.push(name)
            }
          } catch (error) {
            snapshot.errors.push({ name, message: messageOf(error) })
            if (signal?.aborted) break
          }
        }
        snapshot.lastCheck = new Date().toISOString()
      } catch (error) {
        snapshot.errors.push({ name: '', message: messageOf(error) })
      } finally {
        snapshot.checking = false
        onChange(snapshot)
      }
      return snapshot
    }
  }
}
