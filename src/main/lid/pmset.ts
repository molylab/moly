import { t } from '../../renderer/src/strings/t'
import { codeOf, exitStatus } from '../errno'
import { runFileSync, spawnProcess, type ChildProcess } from '../process/spawn'
import { shellQuote } from '../shell-quote'
import { lidHoldersDir } from './lid-holders'
import { DISABLESLEEP_ARGS, parseSleepDisabled, PMSET } from './mac-sleep'

/** Runs a program synchronously and returns its stdout; throws execFileSync's error when it fails. */
export type RunSync = (file: string, args: readonly string[]) => string

export type SleepSwitchOutcome = 'switched' | 'refused'

const SUDO = '/usr/bin/sudo'
const RM = '/bin/rm'
const PS = '/bin/ps'
const DATE = '/bin/date'
const AWK = '/usr/bin/awk'
const START_TOLERANCE_SECONDS = 60

// The main thread waits on these, so a hung sudo or pmset must not freeze Moly for long.
const PMSET_TIMEOUT_MS = 3_000

export const systemRunSync: RunSync = (file, args) =>
  runFileSync(file, args, { timeout: PMSET_TIMEOUT_MS, stdio: ['ignore', 'pipe', 'pipe'] })

// -n never prompts: without the sudoers drop-in sudo fails at once instead of asking for a password.
function sudoPmset(to: 'off' | 'on'): string[] {
  return ['-n', PMSET, ...DISABLESLEEP_ARGS[to]]
}

export function readSleepDisabled(run: RunSync): boolean {
  let output: string
  try {
    output = run(PMSET, ['-g'])
  } catch (error) {
    throw commandFailed('pmset', error)
  }
  return parseSleepDisabled(output)
}

/**
 * Switches Mac sleep off or back on without ever prompting. Synchronous so Quit can switch it back on
 * before Moly exits; 'refused' when sudo will not run pmset without a password.
 */
export function switchSleep(run: RunSync, to: 'off' | 'on'): SleepSwitchOutcome {
  try {
    run(SUDO, sudoPmset(to))
    return 'switched'
  } catch (error) {
    if (passwordRequired(error)) return 'refused'
    throw commandFailed('sudo pmset', error)
  }
}

// What sudo -n prints and exits with when no rule lets it run the command without a password.
function passwordRequired(error: unknown): boolean {
  const stderr = error instanceof Error && 'stderr' in error ? String(error.stderr) : ''
  return exitStatus(error) === 1 && /^sudo: a password is required$/m.test(stderr)
}

function commandFailed(command: string, error: unknown): Error {
  const code = String(exitStatus(error) ?? codeOf(error))
  return new Error(t('errors.macSleepCommandFailed', { command, code }), { cause: error })
}

/** Starts a program that outlives Moly, with its input a pipe from Moly and its output dropped. */
export type SpawnWatchdog = (command: string, args: readonly string[]) => ChildProcess

export const systemSpawnWatchdog: SpawnWatchdog = (command, args) =>
  spawnProcess(command, args, { detached: true, stdio: ['pipe', 'ignore', 'ignore'] })

export interface WatchdogCommands {
  sudo: string
  pmset: string
  rm: string
  ps: string
  date: string
  awk: string
}

export interface WatchdogOptions {
  holders?: string
  selfPid?: number
  commands?: WatchdogCommands
}

const SYSTEM_COMMANDS: WatchdogCommands = {
  sudo: SUDO,
  pmset: PMSET,
  rm: RM,
  ps: PS,
  date: DATE,
  awk: AWK
}

// Uses awk for elapsed-time math so leading zeros (08, 09) are parsed as decimal, not octal.
const ALIVE_CHECK_AWK = [
  'BEGIN{',
  'sub(/^[[:space:]]+/,"",info); sub(/[[:space:]]+$/,"",info);',
  'sp=match(info,/[[:space:]]+/); if(!sp) exit 2;',
  'st=substr(info,1,sp-1); e=substr(info,sp+RLENGTH);',
  'if(st~/^Z/) exit 1;',
  'if(e!~/^([0-9]+-)?([0-9]+:)?[0-9]+:[0-9]+$/) exit 2;',
  'd=0; t=e;',
  'if(index(e,"-")){split(e,p,"-"); d=p[1]+0; t=p[2]}',
  'k=split(t,a,":");',
  'if(k==2) el=d*86400+a[1]*60+a[2];',
  'else if(k==3) el=d*86400+a[1]*3600+a[2]*60+a[3];',
  'else exit 2;',
  'diff=(n-el)-(s/1000); if(diff<0) diff=-diff;',
  `exit (diff<=${START_TOLERANCE_SECONDS}?0:1)}`
].join('')

// `read` returns only at end of input, and Moly never writes: the pipe's write end closes when Moly
// exits or crashes, whatever its pid becomes later. Before switching sleep back on or removing the
// shared marker, check lid-holders so another live Moly keeps sleep off; stale entries go away, and
// malformed or unreadable entries are skipped and kept.
export function watchdogScript(marker: string, options: WatchdogOptions = {}): string {
  const holders = options.holders ?? lidHoldersDir(marker)
  const selfPid = options.selfPid ?? 0
  const cmds = options.commands ?? SYSTEM_COMMANDS
  const rm = shellQuote(cmds.rm)
  const ps = shellQuote(cmds.ps)
  const date = shellQuote(cmds.date)
  const awk = shellQuote(cmds.awk)
  const switchOn = [
    shellQuote(cmds.sudo),
    '-n',
    shellQuote(cmds.pmset),
    ...DISABLESLEEP_ARGS.on
  ].join(' ')
  const skipSelf =
    Number.isSafeInteger(selfPid) && selfPid > 0 ? `[ "$name" = ${selfPid} ] && continue\n    ` : ''
  return [
    'read -r _',
    `holders=${shellQuote(holders)}`,
    'if [ -d "$holders" ]; then',
    `  now=$(${date} +%s)`,
    '  for f in "$holders"/*; do',
    '    [ -f "$f" ] || continue',
    '    name="${f##*/}"',
    '    case "$name" in ""|*[!0-9]*|0*) continue ;; esac',
    `    ${skipSelf}start=""`,
    '    extra=""',
    '    { IFS= read -r start || :; if IFS= read -r extra || [ -n "$extra" ]; then continue; fi; } < "$f" 2>/dev/null',
    '    case "$start" in ""|*[!0-9]*|0*) continue ;; esac',
    '    if ! kill -0 "$name" 2>/dev/null; then',
    `      ${rm} -f -- "$f"`,
    '      continue',
    '    fi',
    `    info=$(LC_ALL=C ${ps} -o stat=,etime= -p "$name" 2>/dev/null) || { ${rm} -f -- "$f"; continue; }`,
    `    case "$info" in "") ${rm} -f -- "$f"; continue ;; esac`,
    `    ${awk} -v s="$start" -v n="$now" -v info="$info" ${shellQuote(ALIVE_CHECK_AWK)}`,
    '    rc=$?',
    '    if [ "$rc" -eq 0 ]; then exit 0; fi',
    `    if [ "$rc" -eq 1 ]; then ${rm} -f -- "$f"; fi`,
    '  done',
    'fi',
    `${switchOn} && exec ${rm} -f -- ${shellQuote(marker)}`
  ].join('\n')
}

/**
 * Starts a process that switches Mac sleep back on and deletes `marker` once Moly is gone, killed or
 * crashed, unless another live Moly is listed in `lid-holders`. Calls `lost` when the watchdog ends
 * while Moly runs. The returned stop ends it without switching anything.
 *
 * It switches sleep on whoever switched it off, so start it just before Moly switches sleep off and
 * stop it once Moly has switched sleep back on or failed to switch it off: sleep the user switched off
 * stays theirs, and no watchdog switches sleep on under a later Moly.
 */
export function startSleepWatchdog(
  spawnChild: SpawnWatchdog,
  marker: string,
  lost: () => void,
  options?: WatchdogOptions
): () => void {
  const child = spawnChild('/bin/sh', ['-c', watchdogScript(marker, options)])
  // A spawn that fails for want of file descriptors makes no pipe.
  const closeInput = (): void => {
    child.stdin?.destroy()
  }
  const ended = (): void => {
    child.removeAllListeners()
    closeInput()
    lost()
  }
  child.once('error', ended).once('exit', ended)
  return () => {
    child.removeAllListeners()
    // Killed before its input closes, so the shell never reaches sudo.
    child.kill('SIGKILL')
    closeInput()
  }
}
