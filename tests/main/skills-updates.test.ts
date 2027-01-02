import { afterEach, expect, it, vi } from 'vitest'
import { mkdir, readFile, rm, writeFile, readdir, rename, cp } from 'node:fs/promises'
import * as errors from '../../src/shared/errors'
import * as placementState from '../../src/main/skills/placement-state'
import * as contentHash from '../../src/main/skills/content-hash'
import { join } from 'node:path'
import { skillUpdates } from '../../src/main/skills/updates'
import * as libraryIndex from '../../src/main/skills/library-index'
import { writeLibraryIndex, readLibraryIndex } from '../../src/main/skills/library-index'
import { hashSkillFolder } from '../../src/main/skills/content-hash'
import { saveSkillEdits } from '../../src/main/skills/edited-copies'
import { placeSkill } from '../../src/main/skills/placement'
import { classifyPlacement } from '../../src/main/skills/placement-state'
import type { GitSkillRunner } from '../../src/main/skills/sources/git'
import { tempRoot, skillMarkdown } from '../fixtures/skills'

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})
async function fixture(): Promise<{
  root: string
  library: string
  source: string
  targets: string[]
  service: ReturnType<typeof skillUpdates>
}> {
  const root = tempRoot('skill-updates')
  const library = join(root, 'library'),
    source = join(root, 'source')
  for (const folder of [source, join(library, 'alpha')]) {
    await mkdir(folder, { recursive: true })
    await writeFile(join(folder, 'SKILL.md'), skillMarkdown('alpha', 'First', 'Old instructions'))
  }
  await writeLibraryIndex(library, {
    version: 1,
    skills: {
      alpha: {
        source: { kind: 'folder', path: source },
        hash: await hashSkillFolder(source),
        sourceHash: await hashSkillFolder(source),
        tags: [],
        addedAt: 'today'
      }
    }
  })
  const targets = [join(root, 'current'), join(root, 'edited'), join(root, 'outdated')]
  for (const target of targets) await placeSkill(library, 'alpha', target)
  await writeFile(join(targets[1], 'alpha', 'SKILL.md'), 'My edits')
  const service = skillUpdates(
    library,
    () => targets,
    async () => ({}),
    () => {}
  )
  return { root, library, source, targets, service }
}
async function useGitSource(library: string, subpath = ''): Promise<void> {
  const index = await readLibraryIndex(library)
  index.skills.alpha.source = {
    kind: 'git',
    url: 'https://example.test/repo',
    ref: '',
    subpath,
    commit: 'a'.repeat(40)
  }
  await writeLibraryIndex(library, index)
}

function gitRunner(commit: string, clone: (repo: string) => Promise<void>): GitSkillRunner {
  return async (args) => {
    if (args[0] === 'ls-remote') return `${commit}\tHEAD\n`
    if (!args.includes('clone')) return commit
    const repo = args.at(-1)
    if (!repo) throw new Error('Missing clone path')
    await mkdir(repo, { recursive: true })
    await clone(repo)
    return ''
  }
}

it('hashes folder sources, previews old/new SKILL.md, updates the library and all unedited copies in one step', async () => {
  const { library, source, targets, service } = await fixture()
  expect((await service.checkSkillUpdates()).updates).toEqual([])
  await writeFile(join(source, 'SKILL.md'), skillMarkdown('alpha', 'Second', 'New instructions'))
  const checked = await service.checkSkillUpdates()
  expect(checked.updates[0]).toMatchObject({
    name: 'alpha',
    kind: 'folder',
    before: expect.stringContaining('Old instructions'),
    after: expect.stringContaining('New instructions')
  })
  expect(await readFile(join(library, 'alpha', 'SKILL.md'), 'utf8')).toContain('Old')
  const result = await service.updateSkill('alpha')
  expect(result.updated).toBe(2)
  expect(result.edited).toEqual([join(targets[1], 'alpha')])
  expect(await readFile(join(targets[1], 'alpha', 'SKILL.md'), 'utf8')).toBe('My edits')
  for (const dir of [library, targets[0], targets[2]])
    expect(await readFile(join(dir, 'alpha', 'SKILL.md'), 'utf8')).toContain('New instructions')
  expect((await service.readSkillUpdates()).updates).toEqual([])
  expect((await readLibraryIndex(library)).skills.alpha.hash).toBe(
    await hashSkillFolder(join(library, 'alpha'))
  )
})
it('persists explicit modes, defaults to tell me, and automatic updates skip edited copies', async () => {
  const { library, source, service } = await fixture()
  expect((await service.readSkillUpdates()).mode).toBe('notify')
  await service.setSkillUpdateMode('auto')
  await writeFile(join(source, 'extra.txt'), 'changed')
  await service.checkSkillUpdates()
  expect(await readFile(join(library, 'alpha', 'extra.txt'), 'utf8')).toBe('changed')
  expect(
    (
      await skillUpdates(
        library,
        () => [],
        async () => ({}),
        () => {}
      ).readSkillUpdates()
    ).mode
  ).toBe('auto')
  await service.setSkillUpdateMode('off')
  expect((await service.readSkillUpdates()).mode).toBe('off')
})
it('keeps failed placements outdated and retries without fetching the source again', async () => {
  const { library, source, targets, service } = await fixture()
  const failedTarget = targets[2]
  const { chmod } = await import('node:fs/promises')
  await chmod(failedTarget, 0o500)
  await writeFile(join(source, 'extra.txt'), 'changed')
  await service.checkSkillUpdates()
  const result = await service.updateSkill('alpha')
  expect(result.failed).toHaveLength(1)
  expect(result.failed[0].path).toBe(join(failedTarget, 'alpha'))
  expect(
    await classifyPlacement(failedTarget, 'alpha', await hashSkillFolder(join(library, 'alpha')))
  ).toBe('outdated')
  await chmod(failedTarget, 0o700)
  await rm(source, { recursive: true })
  const retried = await service.updateSkill('alpha')
  expect(retried.failed).toEqual([])
  expect(
    await classifyPlacement(failedTarget, 'alpha', await hashSkillFolder(join(library, 'alpha')))
  ).toBe('current')
})
it('checks git with ls-remote against the recorded commit using a fake runner and reports sanitized failures', async () => {
  const { library } = await fixture()
  const index = await readLibraryIndex(library)
  index.skills.alpha.source = {
    kind: 'git',
    url: 'https://example.test/repo',
    ref: 'main',
    subpath: 'skills/alpha',
    commit: 'a'.repeat(40)
  }
  await writeLibraryIndex(library, index)
  const run = vi.fn<GitSkillRunner>(async () => `${'a'.repeat(40)}\trefs/heads/main\n`)
  const service = skillUpdates(
    library,
    () => [],
    async () => ({ GIT_SSH_COMMAND: 'ssh -i /custom/key' }),
    () => {},
    run
  )
  expect((await service.checkSkillUpdates()).updates).toEqual([])
  expect(run.mock.calls[0]?.[0]).toEqual([
    'ls-remote',
    '--',
    'https://example.test/repo',
    'refs/heads/main',
    'refs/tags/main',
    'refs/tags/main^{}'
  ])
  expect(run.mock.calls[0]?.[1].env.GIT_SSH_COMMAND).toBe(
    'ssh -i /custom/key -o BatchMode=yes -o StrictHostKeyChecking=yes'
  )
  run.mockRejectedValueOnce({ stderr: 'secret credential', killed: true })
  const failed = await service.checkSkillUpdates()
  expect(failed.errors[0].message).toContain('60 seconds')
  expect(JSON.stringify(failed)).not.toContain('secret')
})
it('previews and updates a git subfolder with a fake runner, records the new commit and removes clone folders', async () => {
  const { library, targets } = await fixture()
  const commit = 'b'.repeat(40)
  await useGitSource(library, 'skills/alpha')
  const clones: string[] = []
  const run = vi.fn(
    gitRunner(commit, async (repo) => {
      clones.push(repo)
      await mkdir(join(repo, 'skills/alpha'), { recursive: true })
      await writeFile(
        join(repo, 'skills/alpha/SKILL.md'),
        skillMarkdown('alpha', 'Updated', 'New git instructions')
      )
    })
  )
  const service = skillUpdates(
    library,
    () => targets,
    async () => ({ PATH: '/fake' }),
    () => {},
    run
  )
  const checked = await service.checkSkillUpdates()
  expect(checked.updates[0]).toMatchObject({
    kind: 'git',
    oldVersion: 'a'.repeat(40),
    newVersion: commit,
    after: expect.stringContaining('New git')
  })
  expect((await service.updateSkill('alpha')).updated).toBe(2)
  expect((await readLibraryIndex(library)).skills.alpha.source).toMatchObject({ commit })
  for (const clone of clones) await expect(readdir(clone)).rejects.toMatchObject({ code: 'ENOENT' })
  expect(run.mock.calls[0]?.[0]).toEqual(['ls-remote', '--', 'https://example.test/repo', 'HEAD'])
})
it('does not apply a source that changed after preview and ignores archives', async () => {
  const { library, source, service } = await fixture()
  await writeFile(join(source, 'extra'), 'preview')
  await service.checkSkillUpdates()
  await writeFile(join(source, 'extra'), 'surprise')
  await expect(service.updateSkill('alpha')).rejects.toThrow('changed since the check')
  await expect(readFile(join(library, 'alpha', 'extra'))).rejects.toMatchObject({ code: 'ENOENT' })
  expect((await readdir(library)).filter((name) => name.startsWith('.update-'))).toEqual([])
  const index = await readLibraryIndex(library)
  index.skills.alpha.source = { kind: 'zip', file: '/no/archive.zip' }
  await writeLibraryIndex(library, index)
  expect((await service.checkSkillUpdates()).updates).toEqual([])
})
it('hashes only importable content so skipped files do not cause perpetual folder updates', async () => {
  const { source, service } = await fixture()
  await mkdir(join(source, '.git'))
  await writeFile(join(source, '.git/index'), 'not skill content')
  expect((await service.checkSkillUpdates()).updates).toEqual([])
  await writeFile(join(source, 'new.txt'), 'content')
  await service.checkSkillUpdates()
  await service.updateSkill('alpha')
  expect((await service.checkSkillUpdates()).updates).toEqual([])
})
it('stops scheduled git work on abort before changing the library', async () => {
  const { library } = await fixture()
  await useGitSource(library)
  const abort = new AbortController()
  const run = vi.fn(async () => {
    abort.abort()
    throw new Error('cancelled')
  })
  const service = skillUpdates(
    library,
    () => [],
    async () => ({}),
    () => {},
    run,
    abort.signal
  )
  expect((await service.checkSkillUpdates()).updates).toEqual([])
  expect(run).toHaveBeenCalledOnce()
  expect((await service.updateSkill('alpha')).failed).toEqual([])
  expect(await readFile(join(library, 'alpha/SKILL.md'), 'utf8')).toContain('Old instructions')
})
it('keeps missing previously managed projects outdated across checks and retries without recreating them', async () => {
  const { root, library, source, targets, service } = await fixture()
  await service.checkSkillUpdates()
  const parked = join(root, 'parked-project')
  const { rename } = await import('node:fs/promises')
  await rename(targets[2], parked)
  await writeFile(join(source, 'extra'), 'new')
  await service.checkSkillUpdates()
  expect((await service.updateSkill('alpha')).failed).toEqual([
    expect.objectContaining({ path: join(targets[2], 'alpha') })
  ])
  await expect(readdir(targets[2])).rejects.toMatchObject({ code: 'ENOENT' })
  const restarted = skillUpdates(
    library,
    () => targets,
    async () => ({}),
    () => {}
  )
  expect((await restarted.updateSkill('alpha')).failed).toHaveLength(1)
  await rename(parked, targets[2])
  expect((await restarted.updateSkill('alpha')).updated).toBe(1)
  expect(
    await classifyPlacement(targets[2], 'alpha', await hashSkillFolder(join(library, 'alpha')))
  ).toBe('current')
})
it('never previews a git SKILL.md link outside the source checkout', async () => {
  const { root, library } = await fixture()
  const secret = join(root, 'outside.txt')
  await writeFile(secret, skillMarkdown('alpha', 'Private', 'private-content'))
  await useGitSource(library)
  const { symlink } = await import('node:fs/promises')
  const run = gitRunner('b'.repeat(40), (repo) => symlink(secret, join(repo, 'SKILL.md')))
  const result = await skillUpdates(
    library,
    () => [],
    async () => ({}),
    () => {},
    run
  ).checkSkillUpdates()
  expect(result.updates).toEqual([])
  expect(result.errors).toHaveLength(1)
  expect(JSON.stringify(result)).not.toContain('private-content')
})
it('updates an already outdated copy and leaves foreign or absent copies alone', async () => {
  const { root, library, source, targets, service } = await fixture()
  const stampPath = join(targets[2], 'alpha/.molylab-skill.json')
  const stamp = await readFile(stampPath, 'utf8')
  await writeFile(stampPath, stamp.replace(/"libraryHash":"[^"]*"/, '"libraryHash":"previous"'))
  const foreign = join(root, 'foreign')
  await mkdir(join(foreign, 'alpha'), { recursive: true })
  await writeFile(join(foreign, 'alpha/SKILL.md'), 'Unmanaged text')
  targets.push(foreign, join(root, 'absent'))
  await writeFile(join(source, 'new-file'), 'content')
  await service.checkSkillUpdates()
  expect((await service.updateSkill('alpha')).updated).toBe(2)
  expect(await readFile(join(foreign, 'alpha/SKILL.md'), 'utf8')).toBe('Unmanaged text')
  await expect(readdir(join(root, 'absent'))).rejects.toMatchObject({ code: 'ENOENT' })
  expect(
    await classifyPlacement(targets[2], 'alpha', await hashSkillFolder(join(library, 'alpha')))
  ).toBe('current')
})

it('restores the library and index when the update cannot save its metadata', async () => {
  const { library, source, targets, service } = await fixture()
  await writeFile(join(source, 'new'), 'content')
  await service.checkSkillUpdates()
  const previous = await readLibraryIndex(library)
  vi.spyOn(libraryIndex, 'writeLibraryIndex').mockRejectedValueOnce(new Error('write blocked'))
  await expect(service.updateSkill('alpha')).rejects.toThrow('write blocked')
  expect(await readLibraryIndex(library)).toEqual(previous)
  await expect(readFile(join(library, 'alpha/new'))).rejects.toMatchObject({ code: 'ENOENT' })
  expect(
    await classifyPlacement(targets[0], 'alpha', await hashSkillFolder(join(library, 'alpha')))
  ).toBe('current')
  expect((await readdir(library)).filter((name) => name.startsWith('.update-'))).toEqual([])
})

it('publishes checks, mode changes and updates, and resets automatic results on the next check', async () => {
  const { library, source, targets } = await fixture()
  const changed = vi.fn<(snapshot: import('../../src/shared/types').SkillUpdatesSnapshot) => void>()
  const service = skillUpdates(
    library,
    () => targets,
    async () => ({}),
    changed
  )
  await service.setSkillUpdateMode('auto')
  expect(changed).toHaveBeenLastCalledWith(expect.objectContaining({ mode: 'auto' }))
  await writeFile(join(source, 'extra'), 'new')
  await service.checkSkillUpdates()
  expect(changed).toHaveBeenLastCalledWith(
    expect.objectContaining({ checking: false, autoUpdated: ['alpha'] })
  )
  expect((await service.readSkillUpdates()).results.alpha.updated).toBe(2)
  await service.checkSkillUpdates()
  expect(changed).toHaveBeenLastCalledWith(
    expect.objectContaining({ autoUpdated: [], results: {} })
  )
  await service.updateSkill('alpha')
  expect(changed).toHaveBeenLastCalledWith(
    expect.objectContaining({ results: { alpha: expect.objectContaining({ updated: 0 }) } })
  )
  service.forget(['alpha'])
  expect((await service.readSkillUpdates()).results).toEqual({})
})

it('forgets a copy deleted by hand when its skills folder is still present', async () => {
  const { library, source, targets, service } = await fixture()
  await service.checkSkillUpdates()
  await writeFile(join(source, 'extra'), 'new')
  await service.checkSkillUpdates()
  await rm(join(targets[2], 'alpha'), { recursive: true })
  const result = await service.updateSkill('alpha')
  expect(result.failed).toEqual([])
  expect((await readLibraryIndex(library)).skills.alpha.placements).not.toContain(targets[2])
  expect(await readdir(targets[2])).toEqual([])
})

it('clears stale placement failures as soon as a new check starts', async () => {
  const { source, targets, service } = await fixture()
  await service.checkSkillUpdates()
  await rm(targets[2], { recursive: true })
  expect((await service.updateSkill('alpha')).failed).toHaveLength(1)
  await rm(source, { recursive: true })
  const checked = await service.checkSkillUpdates()
  expect(checked.errors).toHaveLength(1)
  expect(checked.results).toEqual({})
})

it('honors cancellation immediately before replacing a checked library entry', async () => {
  const { library, source, targets } = await fixture()
  const abort = new AbortController()
  const service = skillUpdates(
    library,
    () => targets,
    async () => ({}),
    () => {},
    undefined,
    abort.signal
  )
  await writeFile(join(source, 'extra'), 'new')
  await service.checkSkillUpdates()
  abort.abort()
  await expect(service.updateSkill('alpha')).rejects.toThrow()
  await expect(readFile(join(library, 'alpha/extra'))).rejects.toMatchObject({ code: 'ENOENT' })
  expect((await readdir(library)).filter((name) => name.startsWith('.update-'))).toEqual([])
})

it.each(['check', 'update'] as const)(
  'recovers an interrupted update before the next %s and allows updating again',
  async (action) => {
    const { library, source, service } = await fixture()
    await writeFile(join(source, 'extra'), 'new')
    const stage = join(library, '.update-interrupted')
    await mkdir(stage)
    await writeFile(join(stage, 'skill-name'), 'alpha')
    await cp(source, join(stage, 'next'), { recursive: true })
    await rename(join(library, 'alpha'), join(stage, 'previous'))
    if (action === 'check') {
      expect((await service.checkSkillUpdates()).errors).toEqual([])
    } else {
      expect((await service.updateSkill('alpha')).failed).toEqual([])
    }
    expect(await readFile(join(library, 'alpha/SKILL.md'), 'utf8')).toContain('Old instructions')
    await expect(readdir(stage)).rejects.toMatchObject({ code: 'ENOENT' })
    expect((await service.checkSkillUpdates()).updates).toHaveLength(1)
    await service.updateSkill('alpha')
    expect(await readFile(join(library, 'alpha/extra'), 'utf8')).toBe('new')
  }
)

it('recovers a complete next folder when an interrupted stage has no previous folder', async () => {
  const { library, service } = await fixture()
  const stage = join(library, '.update-interrupted')
  await mkdir(stage)
  await writeFile(join(stage, 'skill-name'), 'alpha')
  await rename(join(library, 'alpha'), join(stage, 'next'))
  await writeFile(join(stage, 'next/extra'), 'Recovered new version')
  expect((await service.checkSkillUpdates()).errors).toEqual([])
  expect(await readFile(join(library, 'alpha/extra'), 'utf8')).toBe('Recovered new version')
  expect((await readLibraryIndex(library)).skills.alpha.hash).toBe(
    await hashSkillFolder(join(library, 'alpha'))
  )
  await expect(readdir(stage)).rejects.toMatchObject({ code: 'ENOENT' })
})

it.each(['check', 'update'] as const)(
  'discards an incomplete stage before %s when the library is intact',
  async (action) => {
    const { library, service } = await fixture()
    const stage = join(library, '.update-incomplete')
    await mkdir(join(stage, 'next'), { recursive: true })
    await writeFile(join(stage, 'skill-name'), 'alpha')
    await writeFile(join(stage, 'next/extra'), 'Partial copy')
    if (action === 'check') expect((await service.checkSkillUpdates()).errors).toEqual([])
    else expect((await service.updateSkill('alpha')).failed).toEqual([])
    expect(await readFile(join(library, 'alpha/SKILL.md'), 'utf8')).toContain('Old instructions')
    await expect(readdir(stage)).rejects.toMatchObject({ code: 'ENOENT' })
  }
)

it.each(['installed', 'partial'] as const)(
  'restores the indexed previous version over an uncommitted %s library folder',
  async (state) => {
    const { library, source, service } = await fixture()
    const previous = await readLibraryIndex(library)
    const stage = join(library, '.update-interrupted')
    await mkdir(stage)
    await writeFile(join(stage, 'skill-name'), 'alpha')
    await rename(join(library, 'alpha'), join(stage, 'previous'))
    if (state === 'installed') await cp(source, join(library, 'alpha'), { recursive: true })
    else await mkdir(join(library, 'alpha'))
    await writeFile(join(library, 'alpha/extra'), 'Uncommitted content')
    expect((await service.checkSkillUpdates()).errors).toEqual([])
    expect(await readFile(join(library, 'alpha/SKILL.md'), 'utf8')).toContain('Old instructions')
    await expect(readFile(join(library, 'alpha/extra'))).rejects.toMatchObject({ code: 'ENOENT' })
    expect((await readLibraryIndex(library)).skills.alpha.hash).toBe(previous.skills.alpha.hash)
    expect(await hashSkillFolder(join(library, 'alpha'))).toBe(previous.skills.alpha.hash)
    await expect(readdir(stage)).rejects.toMatchObject({ code: 'ENOENT' })
  }
)

it.each(['previous', 'next'] as const)(
  'recovers %s using the recorded skill even when its marker names another library skill',
  async (version) => {
    const { library, service } = await fixture()
    await mkdir(join(library, 'beta'))
    await writeFile(join(library, 'beta/SKILL.md'), skillMarkdown('beta', 'Other', 'Beta'))
    const index = await readLibraryIndex(library)
    index.skills.beta = {
      ...index.skills.alpha,
      source: { kind: 'adopted', path: '/beta' },
      hash: await hashSkillFolder(join(library, 'beta'))
    }
    await writeLibraryIndex(library, index)
    const betaHash = await hashSkillFolder(join(library, 'beta'))
    const stage = join(library, '.update-interrupted')
    await mkdir(stage)
    await writeFile(join(stage, 'skill-name'), 'alpha')
    await rename(join(library, 'alpha'), join(stage, version))
    await writeFile(
      join(stage, version, 'SKILL.md'),
      skillMarkdown('beta', 'Edited alpha', 'Alpha content')
    )
    expect((await service.checkSkillUpdates()).errors).toEqual([])
    expect(await readFile(join(library, 'alpha/SKILL.md'), 'utf8')).toContain('Alpha content')
    expect(await hashSkillFolder(join(library, 'beta'))).toBe(betaHash)
    expect((await readLibraryIndex(library)).skills.beta).toEqual(index.skills.beta)
    expect((await readLibraryIndex(library)).skills.alpha.hash).toBe(
      await hashSkillFolder(join(library, 'alpha'))
    )
    await expect(readdir(stage)).rejects.toMatchObject({ code: 'ENOENT' })
  }
)

it('records the skill before moving the library into the update stage', async () => {
  const { library, source, service } = await fixture()
  await writeFile(join(source, 'extra'), 'new')
  await service.checkSkillUpdates()
  const hashFolder = contentHash.hashSkillFolder
  let recorded = false
  vi.spyOn(contentHash, 'hashSkillFolder').mockImplementation(async (folder) => {
    if (folder.startsWith(join(library, '.update-')) && folder.endsWith('/next')) {
      expect(await readFile(join(folder, '..', 'skill-name'), 'utf8')).toBe('alpha')
      expect(await readFile(join(library, 'alpha/SKILL.md'), 'utf8')).toContain('Old instructions')
      recorded = true
    }
    return hashFolder(folder)
  })
  await service.updateSkill('alpha')
  expect(recorded).toBe(true)
})

it.each([null, '../alpha', 'unindexed'])(
  'removes a stage without version folders despite an unusable skill record (%s)',
  async (name) => {
    const { library, service } = await fixture()
    const stage = join(library, '.update-empty')
    await mkdir(stage)
    if (name !== null) await writeFile(join(stage, 'skill-name'), name)
    expect((await service.checkSkillUpdates()).errors).toEqual([])
    await expect(readdir(stage)).rejects.toMatchObject({ code: 'ENOENT' })
  }
)

it.each([null, '../alpha', 'unindexed'])(
  'preserves an interrupted stage with an unusable skill record (%s)',
  async (name) => {
    const { library, service } = await fixture()
    const stage = join(library, '.update-interrupted')
    await mkdir(stage)
    if (name !== null) await writeFile(join(stage, 'skill-name'), name)
    await rename(join(library, 'alpha'), join(stage, 'previous'))
    expect((await service.checkSkillUpdates()).errors).toEqual([
      {
        name: '',
        message: `Cannot identify the skill for the interrupted update at ${stage}. Its files have been preserved.`
      }
    ])
    expect(await readFile(join(stage, 'previous/SKILL.md'), 'utf8')).toContain('Old instructions')
  }
)

it('names a missing folder source instead of reporting unsafe files', async () => {
  const { source, service } = await fixture()
  await rm(source, { recursive: true })
  const checked = await service.checkSkillUpdates()
  expect(checked.errors).toEqual([
    {
      name: 'alpha',
      message: `The source folder ${source} is missing. Restore it, then check again.`
    }
  ])
})

it('keeps the staged version recoverable when saving recovered metadata fails', async () => {
  const { library, service } = await fixture()
  const stage = join(library, '.update-interrupted')
  await mkdir(stage)
  await writeFile(join(stage, 'skill-name'), 'alpha')
  await rename(join(library, 'alpha'), join(stage, 'next'))
  await writeFile(join(stage, 'next/extra'), 'Recovered new version')
  vi.spyOn(libraryIndex, 'writeLibraryIndex').mockRejectedValueOnce(new Error('write blocked'))
  expect((await service.checkSkillUpdates()).errors).toHaveLength(1)
  expect(await readFile(join(stage, 'next/extra'), 'utf8')).toBe('Recovered new version')
  expect((await service.checkSkillUpdates()).errors).toEqual([])
  expect((await readLibraryIndex(library)).skills.alpha.hash).toBe(
    await hashSkillFolder(join(library, 'alpha'))
  )
  await expect(readdir(stage)).rejects.toMatchObject({ code: 'ENOENT' })
})

it('reports an unreadable target only once when checking recorded placements', async () => {
  const { library, targets, service } = await fixture()
  const index = await readLibraryIndex(library)
  index.skills.alpha.placements = [targets[0]]
  await writeLibraryIndex(library, index)
  const copies = placementState.stampedCopies
  vi.spyOn(placementState, 'stampedCopies').mockImplementation(async (dir) => {
    if (dir === targets[0]) throw new Error('Target is unreadable')
    return copies(dir)
  })
  expect((await service.updateSkill('alpha')).failed).toEqual([
    { path: targets[0], message: 'Target is unreadable' }
  ])
})

it('forgets removed skills across previews, errors, results and automatic updates', async () => {
  const { service } = await fixture()
  const snapshot = await service.readSkillUpdates()
  for (const name of ['alpha', 'beta']) {
    snapshot.updates.push({
      name,
      kind: 'folder',
      oldVersion: 'old',
      newVersion: 'new',
      before: 'before',
      after: 'after',
      changed: false
    })
    snapshot.errors.push({ name, message: 'unavailable' })
    snapshot.results[name] = { updated: 0, edited: ['edited'], failed: [] }
    snapshot.autoUpdated.push(name)
  }
  service.forgetRemoved(['alpha'])
  expect(snapshot.updates.map((item) => item.name)).toEqual(['beta'])
  expect(snapshot.errors.map((item) => item.name)).toEqual(['beta'])
  expect(Object.keys(snapshot.results)).toEqual(['beta'])
  expect(snapshot.autoUpdated).toEqual(['beta'])
})

it('keeps an adopted nested placement recorded after updating', async () => {
  const { root, library, targets, service } = await fixture()
  const { adoptSkill } = await import('../../src/main/skills/adopt')
  const nested = join(targets[0], 'group/beta')
  await mkdir(nested, { recursive: true })
  await writeFile(join(nested, 'SKILL.md'), skillMarkdown('beta', 'Nested', 'original'))
  await adoptSkill(
    library,
    targets[0],
    'group/beta',
    targets,
    () => [],
    () => undefined,
    () => 'claude'
  )
  await service.updateSkill('beta')
  expect((await readLibraryIndex(library)).skills.beta.placements).toContain(targets[0])
  expect(await readFile(join(nested, 'SKILL.md'), 'utf8')).toContain('original')
  expect(await readdir(join(root, 'current'))).toContain('group')
})

it('does not attach private git failures as error causes', async () => {
  const { library } = await fixture()
  const index = await readLibraryIndex(library)
  index.skills.alpha.source = {
    kind: 'git',
    url: 'https://example.test/skills',
    ref: 'main',
    subpath: '',
    commit: 'old'
  }
  await writeLibraryIndex(library, index)
  const secret = Object.assign(new Error('private token'), { stderr: 'password' })
  const messages = vi.spyOn(errors, 'messageOf')
  const checker = skillUpdates(
    library,
    () => [],
    async () => ({}),
    () => {},
    async () => {
      throw secret
    }
  )
  expect((await checker.checkSkillUpdates()).errors).toHaveLength(1)
  expect(messages).toHaveBeenCalled()
  for (const [error] of messages.mock.calls) {
    let cause: unknown = error
    while (cause instanceof Error) {
      expect(cause === secret).toBe(false)
      cause = cause.cause
    }
  }
})

// Replaced project copies land in the same trash folder; only they carry a stamp.
async function trashed(root: string): Promise<string[]> {
  const trash = join(root, '.molylab-trash')
  const folders: string[] = []
  for (const slot of await readdir(trash).catch(() => [])) {
    const folder = join(trash, slot, 'alpha')
    if (!(await readdir(folder)).includes(contentHash.STAMP_FILE)) folders.push(folder)
  }
  return folders
}

async function changeLibrary(library: string): Promise<string> {
  const text = skillMarkdown('alpha', 'First', 'My instructions')
  await writeFile(join(library, 'alpha/SKILL.md'), text)
  await writeFile(join(library, 'alpha/mine.txt'), 'mine')
  return text
}

it.each(['notify', 'auto'] as const)(
  'keeps a skill changed in the library when a new version comes in %s mode',
  async (mode) => {
    const { root, library, source, service } = await fixture()
    await service.setSkillUpdateMode(mode)
    const mine = await changeLibrary(library)
    await writeFile(join(source, 'extra'), 'new')
    expect(await service.checkSkillUpdates()).toMatchObject({
      errors: [],
      autoUpdated: [],
      updates: [{ name: 'alpha', changed: true }]
    })
    expect(await readFile(join(library, 'alpha/SKILL.md'), 'utf8')).toBe(mine)
    expect(await readFile(join(library, 'alpha/mine.txt'), 'utf8')).toBe('mine')
    expect(await trashed(root)).toEqual([])
  }
)

it('asks with the differences and changes nothing until a changed skill is replaced', async () => {
  const { root, library, source, targets, service } = await fixture()
  const mine = await changeLibrary(library)
  const theirs = skillMarkdown('alpha', 'Second', 'New instructions')
  await writeFile(join(source, 'SKILL.md'), theirs)
  await service.checkSkillUpdates()
  const index = await readLibraryIndex(library)
  const plain = { beforeMode: false, afterMode: false }
  expect(await service.updateSkill('alpha')).toEqual({
    updated: 0,
    edited: [],
    failed: [],
    differences: [
      { path: 'SKILL.md', before: theirs, after: mine, ...plain },
      { path: 'mine.txt', before: null, after: 'mine', ...plain }
    ]
  })
  expect(await readFile(join(library, 'alpha/SKILL.md'), 'utf8')).toBe(mine)
  expect(await readFile(join(library, 'alpha/mine.txt'), 'utf8')).toBe('mine')
  expect(await readFile(join(targets[0], 'alpha/SKILL.md'), 'utf8')).toContain('Old instructions')
  expect(await readLibraryIndex(library)).toEqual(index)
  expect((await service.readSkillUpdates()).updates).toMatchObject([
    { name: 'alpha', changed: true }
  ])
  expect(await trashed(root)).toEqual([])
  expect((await readdir(library)).filter((name) => name.startsWith('.update-'))).toEqual([])
})

it('replaces a changed skill and says where in the trash folder the old one is', async () => {
  const { root, library, source, targets, service } = await fixture()
  const mine = await changeLibrary(library)
  await writeFile(join(source, 'extra'), 'new')
  const [offered] = (await service.checkSkillUpdates()).updates
  const result = await service.updateSkill('alpha', offered.newVersion)
  const [old, ...others] = await trashed(root)
  expect(others).toEqual([])
  expect(result).toMatchObject({ updated: 2, trashed: old })
  expect(result.differences).toBeUndefined()
  expect(await readFile(join(old, 'SKILL.md'), 'utf8')).toBe(mine)
  expect(await readFile(join(old, 'mine.txt'), 'utf8')).toBe('mine')
  expect(await readdir(join(library, 'alpha'))).toEqual(['SKILL.md', 'extra'])
  expect(await readFile(join(targets[0], 'alpha/extra'), 'utf8')).toBe('new')
  const hash = await hashSkillFolder(source)
  expect((await readLibraryIndex(library)).skills.alpha).toMatchObject({ hash, sourceHash: hash })
  expect((await service.readSkillUpdates()).updates).toEqual([])
})

it('asks about a skill changed after the check', async () => {
  const { root, library, source, service } = await fixture()
  await writeFile(join(source, 'extra'), 'new')
  expect((await service.checkSkillUpdates()).updates).toMatchObject([{ changed: false }])
  const mine = await changeLibrary(library)
  expect((await service.updateSkill('alpha')).differences?.map((file) => file.path)).toEqual([
    'SKILL.md',
    'extra',
    'mine.txt'
  ])
  expect((await service.readSkillUpdates()).updates).toMatchObject([{ changed: true }])
  expect(await readFile(join(library, 'alpha/SKILL.md'), 'utf8')).toBe(mine)
  expect(await trashed(root)).toEqual([])
})

it.each([
  ['the source changed', async () => {}, 'newer'],
  [
    'a later check found a newer version',
    async (service: ReturnType<typeof skillUpdates>) => void (await service.checkSkillUpdates()),
    'newer'
  ],
  [
    'a later check found no new version',
    async (service: ReturnType<typeof skillUpdates>) => void (await service.checkSkillUpdates()),
    null
  ]
])(
  'replaces a changed skill only with the version the person was asked about (%s)',
  async (_, before, extra) => {
    const { root, library, source, service } = await fixture()
    const mine = await changeLibrary(library)
    await writeFile(join(source, 'extra'), 'new')
    const [offered] = (await service.checkSkillUpdates()).updates
    await service.updateSkill('alpha')
    if (extra === null) await rm(join(source, 'extra'))
    else await writeFile(join(source, 'extra'), extra)
    await before(service)
    await expect(service.updateSkill('alpha', offered.newVersion)).rejects.toThrow(
      'changed since the check'
    )
    expect(await readFile(join(library, 'alpha/SKILL.md'), 'utf8')).toBe(mine)
    expect(await readFile(join(library, 'alpha/mine.txt'), 'utf8')).toBe('mine')
    expect(await trashed(root)).toEqual([])
  }
)

it('refreshes project copies without taking the version that waits for a changed skill', async () => {
  const { root, library, source, targets, service } = await fixture()
  const mine = await changeLibrary(library)
  await writeFile(join(source, 'extra'), 'new')
  await service.checkSkillUpdates()
  expect(await service.refreshSkill('alpha')).toMatchObject({ updated: 2, failed: [] })
  for (const dir of [library, targets[0], targets[2]])
    expect(await readFile(join(dir, 'alpha/SKILL.md'), 'utf8')).toBe(mine)
  expect((await service.readSkillUpdates()).updates).toMatchObject([
    { name: 'alpha', changed: true }
  ])
  expect(await trashed(root)).toEqual([])
  await rm(targets[2], { recursive: true })
  expect((await service.refreshSkill('alpha')).failed).toMatchObject([
    { path: join(targets[2], 'alpha') }
  ])
})

it('puts a changed skill back from the trash folder when the update fails', async () => {
  const { root, library, source, service } = await fixture()
  const mine = await changeLibrary(library)
  await writeFile(join(source, 'extra'), 'new')
  const [offered] = (await service.checkSkillUpdates()).updates
  vi.spyOn(libraryIndex, 'writeLibraryIndex').mockRejectedValueOnce(new Error('write blocked'))
  await expect(service.updateSkill('alpha', offered.newVersion)).rejects.toThrow('write blocked')
  expect(await readFile(join(library, 'alpha/SKILL.md'), 'utf8')).toBe(mine)
  expect(await readFile(join(library, 'alpha/mine.txt'), 'utf8')).toBe('mine')
  expect(await trashed(root)).toEqual([])
})

it('leaves a skill alone that is changed while its automatic update is being prepared', async () => {
  const { root, library, source, service } = await fixture()
  await service.setSkillUpdateMode('auto')
  await writeFile(join(source, 'extra'), 'new')
  const hashFolder = contentHash.hashSkillFolder
  vi.spyOn(contentHash, 'hashSkillFolder').mockImplementation(async (folder) => {
    if (folder.startsWith(join(library, '.update-'))) await changeLibrary(library)
    return hashFolder(folder)
  })
  expect(await service.checkSkillUpdates()).toMatchObject({
    errors: [],
    autoUpdated: [],
    updates: [{ name: 'alpha', changed: true }]
  })
  expect(await readFile(join(library, 'alpha/mine.txt'), 'utf8')).toBe('mine')
  expect(await trashed(root)).toEqual([])
  expect((await readdir(library)).filter((name) => name.startsWith('.update-'))).toEqual([])
})

it('offers a copy saved as the library version only once its source has a new version', async () => {
  const { library, source, targets, service } = await fixture()
  await service.setSkillUpdateMode('auto')
  const saved = skillMarkdown('alpha', 'First', 'Saved from a project')
  await writeFile(join(targets[1], 'alpha/SKILL.md'), saved)
  await saveSkillEdits(library, 'alpha', targets[1], targets)
  expect(await service.checkSkillUpdates()).toMatchObject({ errors: [], updates: [] })
  await writeFile(join(source, 'extra'), 'new')
  expect(await service.checkSkillUpdates()).toMatchObject({
    autoUpdated: [],
    updates: [{ name: 'alpha', changed: true }]
  })
  for (const dir of [library, ...targets])
    expect(await readFile(join(dir, 'alpha/SKILL.md'), 'utf8')).toBe(saved)
  expect((await service.updateSkill('alpha')).differences).toMatchObject([
    { path: 'SKILL.md', after: saved },
    { path: 'extra', before: 'new', after: null }
  ])
  expect(await readFile(join(library, 'alpha/SKILL.md'), 'utf8')).toBe(saved)
})

it.each(['notify', 'auto'] as const)(
  'updates an unchanged skill at once without filling the trash folder in %s mode',
  async (mode) => {
    const { root, library, source, service } = await fixture()
    await service.setSkillUpdateMode(mode)
    await writeFile(join(source, 'extra'), 'new')
    await service.checkSkillUpdates()
    if (mode === 'notify') {
      const result = await service.updateSkill('alpha')
      expect(result.updated).toBe(2)
      expect(result.differences).toBeUndefined()
      expect(result.trashed).toBeUndefined()
    }
    expect((await service.readSkillUpdates()).updates).toEqual([])
    expect(await readFile(join(library, 'alpha/extra'), 'utf8')).toBe('new')
    expect(await trashed(root)).toEqual([])
  }
)

it('keeps the replaced folder when the library never recorded what the source gave', async () => {
  const { root, library, source, service } = await fixture()
  const index = await readLibraryIndex(library)
  delete index.skills.alpha.sourceHash
  await writeLibraryIndex(library, index)
  await writeFile(join(source, 'extra'), 'new')
  await service.checkSkillUpdates()
  await service.updateSkill('alpha')
  const [old, ...others] = await trashed(root)
  expect(others).toEqual([])
  expect(await readFile(join(old, 'SKILL.md'), 'utf8')).toContain('Old instructions')
})

it.each([
  ['the same files', 'Old instructions', []],
  ['new files', 'New instructions', [{ name: 'alpha', changed: true }]]
])(
  'offers a changed git skill a commit only when it changes the skill (%s)',
  async (_, body, expected) => {
    const { library } = await fixture()
    await useGitSource(library)
    await changeLibrary(library)
    const service = skillUpdates(
      library,
      () => [],
      async () => ({}),
      () => {},
      gitRunner('b'.repeat(40), (repo) =>
        writeFile(join(repo, 'SKILL.md'), skillMarkdown('alpha', 'First', body))
      )
    )
    const checked = await service.checkSkillUpdates()
    expect(checked.errors).toEqual([])
    expect(checked.updates).toMatchObject(expected)
    expect(checked.updates).toHaveLength(expected.length)
  }
)

it.each(['previous', 'next'] as const)(
  'knows after recovering the %s folder whether the skill is changed',
  async (version) => {
    const { library, source, service } = await fixture()
    await changeLibrary(library)
    const stage = join(library, '.update-interrupted')
    await mkdir(stage)
    await writeFile(join(stage, 'skill-name'), 'alpha')
    await rename(join(library, 'alpha'), join(stage, version))
    await writeFile(join(source, 'extra'), 'new')
    expect(await service.checkSkillUpdates()).toMatchObject({
      errors: [],
      updates: [{ name: 'alpha', changed: version === 'previous' }]
    })
  }
)
