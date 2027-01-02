import { spawnSync } from 'node:child_process'
import { EventEmitter } from 'node:events'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  unlinkSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest'
import {
  readSleepDisabled,
  startSleepWatchdog,
  switchSleep,
  watchdogScript,
  type RunSync,
  type SpawnWatchdog
} from '../../../src/main/lid/pmset'
import { shellQuote } from '../../../src/main/shell-quote'
import type { ChildProcess } from '../../../src/main/process/spawn'
import { tEnglish } from '../../../src/renderer/src/strings/t'

// The shape of execFileSync's error for a program that ran and exited non-zero.
function exited(status: number, stderr: string): Error {
  return Object.assign(new Error(`Command failed`), { status, stderr })
}

function fakeRun(result: string | Error): { run: RunSync; calls: string[][] } {
  const calls: string[][] = []
  const run: RunSync = (file, args) => {
    calls.push([file, ...args])
    if (result instanceof Error) throw result
    return result
  }
  return { run, calls }
}

describe('readSleepDisabled', () => {
  it('reads SleepDisabled from pmset -g', () => {
    const { run, calls } = fakeRun('System-wide power settings:\n SleepDisabled\t\t1\n')
    expect(readSleepDisabled(run)).toBe(true)
    expect(calls).toEqual([['/usr/bin/pmset', '-g']])
  })

  it('says pmset failed with its exit status', () => {
    const { run } = fakeRun(exited(1, 'pmset: error\n'))
    expect(() => readSleepDisabled(run)).toThrow(
      tEnglish('errors.macSleepCommandFailed', { command: 'pmset', code: '1' })
    )
  })
})

describe('switchSleep', () => {
  it.each([
    ['off', '1'],
    ['on', '0']
  ] as const)('switches sleep %s through sudo -n, which never prompts', (to, value) => {
    const { run, calls } = fakeRun('')
    expect(switchSleep(run, to)).toBe('switched')
    expect(calls).toEqual([['/usr/bin/sudo', '-n', '/usr/bin/pmset', '-a', 'disablesleep', value]])
  })

  it('reports refused when sudo wants a password', () => {
    const { run } = fakeRun(exited(1, 'sudo: a password is required\n'))
    expect(switchSleep(run, 'off')).toBe('refused')
  })

  it.each([
    ['pmset fails', 'pmset: Error setting disablesleep\n'],
    [
      'sudo warns, then pmset fails',
      'sudo: unable to resolve host mac: nodename nor servname provided\npmset: error\n'
    ]
  ])('throws when %s', (_case, stderr) => {
    const { run } = fakeRun(exited(1, stderr))
    expect(() => switchSleep(run, 'off')).toThrow(
      tEnglish('errors.macSleepCommandFailed', { command: 'sudo pmset', code: '1' })
    )
  })

  it('throws, not refused, when sudo is killed at the timeout', () => {
    const timedOut = Object.assign(new Error('spawnSync /usr/bin/sudo ETIMEDOUT'), {
      code: 'ETIMEDOUT',
      status: null,
      stderr: 'sudo: a password is required\n'
    })
    const { run } = fakeRun(timedOut)
    expect(() => switchSleep(run, 'on')).toThrow(
      tEnglish('errors.macSleepCommandFailed', { command: 'sudo pmset', code: 'ETIMEDOUT' })
    )
  })
})

function fakeWatchdog(stdin: PassThrough | null = new PassThrough()): {
  spawn: Mock<SpawnWatchdog>
  child: ChildProcess
  kill: Mock<(signal?: NodeJS.Signals) => boolean>
} {
  const kill = vi.fn<(signal?: NodeJS.Signals) => boolean>(() => true)
  const child = Object.assign(new EventEmitter(), { stdin, kill }) as unknown as ChildProcess
  return { spawn: vi.fn<SpawnWatchdog>(() => child), child, kill }
}

const MARKER = '/Users/a/Library/Application Support/Moly Lab/mac-sleep-off'
const HOLDERS = '/Users/a/Library/Application Support/Moly Lab/lid-holders'

describe('startSleepWatchdog', () => {
  it('starts a shell that waits for the end of its input, checks lid-holders, then switches sleep on and deletes the marker', () => {
    const { spawn } = fakeWatchdog()
    const marker = "/Users/a/Library/Application Support/Moly Lab/it's"
    const holders = '/Users/a/Library/Application Support/Moly Lab/lid-holders'
    startSleepWatchdog(spawn, marker, vi.fn(), { holders, selfPid: 42 })
    expect(spawn).toHaveBeenCalledWith('/bin/sh', [
      '-c',
      watchdogScript(marker, { holders, selfPid: 42 })
    ])
    const script = spawn.mock.calls[0][1][1]
    expect(script.startsWith('read -r _\n')).toBe(true)
    expect(script).toContain(`holders=${shellQuote(holders)}`)
    expect(script).toContain('[ "$name" = 42 ] && continue')
    expect(
      script.endsWith(
        `'/usr/bin/sudo' -n '/usr/bin/pmset' -a disablesleep 0 && exec '/bin/rm' -f -- '/Users/a/Library/Application Support/Moly Lab/it'\\''s'`
      )
    ).toBe(true)
  })

  it('defaults holders next to the marker when options are omitted', () => {
    const { spawn } = fakeWatchdog()
    startSleepWatchdog(spawn, MARKER, vi.fn())
    expect(spawn.mock.calls[0][1][1]).toContain(`holders=${shellQuote(HOLDERS)}`)
  })

  it('kills the shell before closing its input, so a stop switches nothing', () => {
    const stdin = new PassThrough()
    const { spawn, child, kill } = fakeWatchdog(stdin)
    const lost = vi.fn()
    const stop = startSleepWatchdog(spawn, MARKER, lost)
    let inputOpenAtKill = false
    kill.mockImplementation(() => {
      inputOpenAtKill = !stdin.destroyed
      return true
    })
    stop()
    expect(kill).toHaveBeenCalledWith('SIGKILL')
    expect(inputOpenAtKill).toBe(true)
    expect(stdin.destroyed).toBe(true)
    child.emit('exit', null, 'SIGKILL')
    expect(lost).not.toHaveBeenCalled()
    expect(child.listenerCount('exit') + child.listenerCount('error')).toBe(0)
  })

  it.each([
    ['exit', [1, null]],
    ['error', [new Error('spawn /bin/sh ENOENT')]]
  ] as const)('reports a watchdog lost on %s once and lets go of it', (event, args) => {
    const stdin = new PassThrough()
    const { spawn, child } = fakeWatchdog(stdin)
    const lost = vi.fn()
    startSleepWatchdog(spawn, MARKER, lost)
    child.emit(event, ...args)
    child.emit('exit', 1, null)
    expect(lost).toHaveBeenCalledTimes(1)
    expect(stdin.destroyed).toBe(true)
  })

  it('reports a watchdog that could not start for want of file descriptors, which has no pipe', () => {
    const { spawn, child } = fakeWatchdog(null)
    const lost = vi.fn()
    const stop = startSleepWatchdog(spawn, MARKER, lost)
    child.emit('error', Object.assign(new Error('spawn EMFILE'), { code: 'EMFILE' }))
    expect(lost).toHaveBeenCalledTimes(1)
    expect(stop).not.toThrow()
  })
})

describe.skipIf(process.platform === 'win32')('watchdogScript multi-instance behavior', () => {
  const roots: string[] = []
  afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
  })

  function runWatchdog(options: {
    selfPid?: number
    setup?: (paths: { holders: string; marker: string; psOut: string; nowSec: number }) => void
  }): { pmsetCalled: boolean; markerExists: boolean; holderFiles: string[]; stderr: string } {
    const root = mkdtempSync(join(tmpdir(), 'moly-watchdog-'))
    roots.push(root)
    const holders = join(root, "it's holders")
    const marker = join(root, "it's marker")
    const logFile = join(root, 'sudo.log')
    const psOut = join(root, 'ps.out')
    const fakeSudo = join(root, 'sudo')
    const fakePs = join(root, 'ps')
    writeFileSync(marker, '')
    writeFileSync(fakeSudo, `#!/bin/sh\necho "$*" >> ${shellQuote(logFile)}\n`, { mode: 0o755 })
    writeFileSync(fakePs, `#!/bin/sh\ncat ${shellQuote(psOut)} 2>/dev/null || exit 1\n`, {
      mode: 0o755
    })
    const nowSec = Math.floor(Date.now() / 1000)
    options.setup?.({ holders, marker, psOut, nowSec })
    const script = watchdogScript(marker, {
      holders,
      selfPid: options.selfPid,
      commands: {
        sudo: fakeSudo,
        pmset: '/usr/bin/pmset',
        rm: '/bin/rm',
        ps: fakePs,
        date: '/bin/date',
        awk: '/usr/bin/awk'
      }
    })
    const result = spawnSync('/bin/sh', ['-c', script], { input: '', encoding: 'utf8' })
    expect(result.status).toBe(0)
    const pmsetCalled = existsSync(logFile)
    if (pmsetCalled) unlinkSync(logFile)
    return {
      pmsetCalled,
      markerExists: existsSync(marker),
      holderFiles: existsSync(holders) ? readdirSync(holders).sort() : [],
      stderr: result.stderr
    }
  }

  it('restores sleep and deletes the marker when lid-holders does not exist', () => {
    const out = runWatchdog({})
    expect(out).toEqual({ pmsetCalled: true, markerExists: false, holderFiles: [], stderr: '' })
  })

  it('keeps sleep off and leaves the marker when another live holder exists', () => {
    const out = runWatchdog({
      setup: ({ holders, psOut, nowSec }) => {
        mkdirSync(holders)
        writeFileSync(join(holders, String(process.pid)), String((nowSec - 125) * 1000))
        writeFileSync(psOut, 'S  02:05\n')
      }
    })
    expect(out).toEqual({
      pmsetCalled: false,
      markerExists: true,
      holderFiles: [String(process.pid)],
      stderr: ''
    })
  })

  it('parses elapsed time with leading zeros without octal errors', () => {
    const out = runWatchdog({
      setup: ({ holders, psOut, nowSec }) => {
        mkdirSync(holders)
        const elapsed = 86400 + 8 * 3600 + 9 * 60 + 8
        writeFileSync(join(holders, String(process.pid)), String((nowSec - elapsed) * 1000))
        writeFileSync(psOut, 'S  1-08:09:08\n')
      }
    })
    expect(out.pmsetCalled).toBe(false)
    expect(out.markerExists).toBe(true)
  })

  it('respects the 60s start-time tolerance and removes reused pid entries', () => {
    const within = runWatchdog({
      setup: ({ holders, psOut, nowSec }) => {
        mkdirSync(holders)
        writeFileSync(join(holders, String(process.pid)), String((nowSec - 60) * 1000))
        writeFileSync(psOut, 'S  00:00\n')
      }
    })
    expect(within.pmsetCalled).toBe(false)
    expect(within.markerExists).toBe(true)

    const reused = runWatchdog({
      setup: ({ holders, psOut, nowSec }) => {
        mkdirSync(holders)
        writeFileSync(join(holders, String(process.pid)), String((nowSec - 3600) * 1000))
        writeFileSync(psOut, 'S  00:10\n')
      }
    })
    expect(reused).toEqual({ pmsetCalled: true, markerExists: false, holderFiles: [], stderr: '' })
  })

  it('removes dead and zombie holder entries and restores sleep', () => {
    const dead = runWatchdog({
      setup: ({ holders, nowSec }) => {
        mkdirSync(holders)
        writeFileSync(join(holders, '999999'), String(nowSec * 1000))
      }
    })
    expect(dead).toEqual({ pmsetCalled: true, markerExists: false, holderFiles: [], stderr: '' })

    const zombie = runWatchdog({
      setup: ({ holders, psOut, nowSec }) => {
        mkdirSync(holders)
        writeFileSync(join(holders, String(process.pid)), String(nowSec * 1000))
        writeFileSync(psOut, 'Z+  00:05\n')
      }
    })
    expect(zombie).toEqual({ pmsetCalled: true, markerExists: false, holderFiles: [], stderr: '' })
  })

  it('skips malformed, multiline, and temp entries without deleting them', () => {
    const out = runWatchdog({
      setup: ({ holders, psOut, nowSec }) => {
        mkdirSync(holders)
        writeFileSync(join(holders, String(process.pid)), `${nowSec * 1000}\nsecond`)
        writeFileSync(join(holders, '.temp.tmp'), String(nowSec * 1000))
        writeFileSync(psOut, 'S  00:00\n')
      }
    })
    expect(out.pmsetCalled).toBe(true)
    expect(out.markerExists).toBe(false)
    expect(out.holderFiles).toEqual(['.temp.tmp', String(process.pid)])
  })

  it('skips selfPid so a crashing instance does not hold sleep off for itself', () => {
    const out = runWatchdog({
      selfPid: process.pid,
      setup: ({ holders, psOut, nowSec }) => {
        mkdirSync(holders)
        writeFileSync(join(holders, String(process.pid)), String(nowSec * 1000))
        writeFileSync(psOut, 'S  00:05\n')
      }
    })
    expect(out.pmsetCalled).toBe(true)
    expect(out.markerExists).toBe(false)
    expect(out.holderFiles).toEqual([String(process.pid)])
  })
})
