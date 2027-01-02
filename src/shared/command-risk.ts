import { listNames, t } from '../renderer/src/strings/t'
import { isWithin, pathIn } from './path-rules'
import type { Platform } from './platform'

export type SafeKind = 'tests' | 'checks' | 'history' | 'reads'
export type OutsideReason = 'deletes' | 'network' | 'publishes' | 'elsewhere'

export type Risk =
  | { level: 'safe'; kind: SafeKind }
  | { level: 'local' }
  | { level: 'outside'; reasons: OutsideReason[] }
  | { level: 'unknown' }

function setOf(list: string): Set<string> {
  return new Set(list.split(' '))
}

const SAFE_ORDER: SafeKind[] = ['tests', 'checks', 'history', 'reads']
const REASON_ORDER: OutsideReason[] = ['deletes', 'network', 'publishes', 'elsewhere']

const READS = setOf(
  'ls cat head tail wc grep ag pwd which file stat diff tree echo printf uniq cut tr jq du df basename dirname realpath readlink date nl less more true false test sleep export cd'
)
const TEST_RUNNERS = setOf('vitest jest mocha pytest')
const LOCAL_WRITERS = setOf('mkdir touch cp mv ln chmod tee patch')
export const DELETERS = setOf('rm rmdir unlink shred trash')
const NETWORK = setOf('curl wget ssh scp rsync nc ping brew')
const PATTERN_FIRST = setOf('grep rg ag sed awk')
const NULL_DEVICES = setOf('/dev/null /dev/stdout /dev/stderr')

const GIT_HISTORY = setOf('status log diff show blame shortlog describe rev-parse ls-files reflog')
const GIT_LOCAL = setOf(
  'add commit checkout switch restore merge rebase cherry-pick revert mv stash tag branch reset'
)
const GIT_NETWORK = setOf('fetch pull clone ls-remote submodule')
// The last part of a setting's name when its value is a program git runs, or a path that can name one.
const GIT_PROGRAM_SETTINGS = setOf(
  'alternaterefscommand askpass clean cmd command defaultkeycommand difffilter driver editor external fsmonitor gitproxy helper hookspath pager path process program smudge sshcommand textconv uploadpack'
)
const INERT_SETTING_VALUE = /^(?:true|yes|on|1|false|no|off|0|cat|:|\/dev\/null)?$/i
// A folder or file called `cat` or `1` is as real as any other.
const INERT_PATH_VALUE = /^(?:\/dev\/null)?$/
// The letters left out take the rest of the word.
const GREP_OPENS_IN_PROGRAM = /^(?:-[^-efABCm]*O|--op[a-z-]*=)./
const PACKAGE_MANAGERS = setOf('npm pnpm yarn bun')
const PACKAGE_NETWORK = setOf(
  'install i ci add update up upgrade remove rm uninstall audit outdated view info'
)
const GH_PUBLISH_ACTIONS = setOf('create merge edit close comment delete review upload reopen')

const ASSIGNMENT = /^\(*([A-Za-z_]\w*)((?:\[.*\])?\+?)=(.*)$/s
// `env` takes any name.
const ENV_ASSIGNMENT = /^([^-=][^=]*)=(.*)$/s
// A subscript with spaces reaches over several words.
const SUBSCRIPT_OPENS = /^\(*[A-Za-z_]\w*\[/
const SUBSCRIPT_CLOSES = /\]\+?=/
// `((`, or a subscript that is not a plain number: arithmetic, which can run what a variable holds.
const ARITHMETIC_WORD = /^(?:\(\(|\(*[A-Za-z_]\w*\[(?!\d+\]))/
// A substitution the parser let through was quoted, and evaluating the subscript still runs it.
const SUBSCRIPT_RUNS = /\w\[.*(?:\$\(|`)/s
// Unlike ARITHMETIC_WORD, found anywhere in an expression.
const SUBSCRIPT_IN_EXPRESSION = /[A-Za-z_]\w*\[(?!\d+\])/
// A `printf` conversion that reads its value, or `*` its width, as a number.
const NUMERIC_CONVERSION = /%[-+ #0-9.]*[^-+ #0-9.%sbqc]/
// With one of these, `export` makes a variable whose values, now or later, are arithmetic.
const EXPORTS_NUMBER = /^-[A-Za-z]*[iEF]/
// The shell runs these itself, so no variable changes what they do; some evaluate a subscript in
// their words.
const BUILTINS = setOf('cd echo export false printf pwd test true')
// With the test runners and package managers, these start the project's own code, which reads
// variables as ordinary input.
const CODE_STARTERS = setOf('npx bunx make node playwright go cargo tsc eslint prettier')
const NODE_LOADS_FILE =
  /(?:^|[\s"'])(?:-r|--require|--import|--(?:experimental[-_])?loader)(?=[\s="']|$)/
// A value taken from elsewhere cannot be read; what NODE_OPTIONS already holds is judged where it is set.
const TAKES_OTHER_VALUE = /\$(?!NODE_OPTIONS\b|\{NODE_OPTIONS\})/
// None of these can name a program, a settings file or a file to write.
const HARMLESS_VARIABLE =
  /^(?:LANG|LANGUAGE|LC_[A-Z]+|TZ|TERM|COLORTERM|COLUMNS|LINES|NO_COLOR|FORCE_COLOR|CLICOLOR|CLICOLOR_FORCE|LSCOLORS|LS_COLORS|GREP_COLORS?|GIT_(?:AUTHOR|COMMITTER)_(?:NAME|EMAIL|DATE))$/
// Names, of variables and of git settings, whose value is a path.
const PATH_NAME =
  /(?:HOME|PATH|DIR|DIRECTORY|FILE|TREE)$|^(?:BASH_ENV|GIT_CONFIG_(?:GLOBAL|SYSTEM)|LESSKEY(?:IN)?(?:_SYSTEM)?)$/i

const HIDING_OPENERS = setOf('$( <( >( <<')

// `words` end with the files the command reads from through `<`.
interface SimpleCommand {
  words: string[]
  writes: string[]
}

interface Variable {
  name: string
  // null where the line does not show it: `+=`, an array element, `export NAME`.
  value: string | null
}

const safe = (kind: SafeKind): Risk => ({ level: 'safe', kind })
const LOCAL: Risk = { level: 'local' }
const UNKNOWN: Risk = { level: 'unknown' }
const outside = (...reasons: OutsideReason[]): Risk => ({ level: 'outside', reasons })

// The character the shell reads at `at`: it drops a backslash-newline before it reads operators, so
// one can split `$(`.
function shellCharAt(line: string, at: number): string {
  let from = at
  while (line.startsWith('\\\n', from)) from += 2
  return line[from] ?? ''
}

// Splits a shell line into simple commands. Anything that hides what runs (command substitution,
// process substitution, here-documents, unbalanced quotes) makes the whole line unreadable: null.
export function parseCommandLine(line: string): SimpleCommand[] | null {
  const commands: SimpleCommand[] = []
  let words: string[] = []
  let reads: string[] = []
  let writes: string[] = []
  let word = ''
  let quoted = false
  // The redirect whose word comes next: `<`, `<&`, `>` or `>&`.
  let redirect = ''
  const endWord = (): void => {
    if (word || quoted) {
      const list = redirect === '' ? words : redirect.startsWith('<') ? reads : writes
      // After `&` a number is a stream and `-` closes one; anything else is a file.
      if (!redirect.endsWith('&') || !/^[\d-]+$/.test(word)) list.push(word)
      redirect = ''
    }
    word = ''
    quoted = false
  }
  const endCommand = (): boolean => {
    endWord()
    if (redirect) return false
    if (words.length || reads.length || writes.length)
      commands.push({ words: [...words, ...reads], writes })
    words = []
    reads = []
    writes = []
    return true
  }
  for (let i = 0; i < line.length; i++) {
    const char = line[i]
    const next = line[i + 1]
    if (char === '`' || HIDING_OPENERS.has(char + shellCharAt(line, i + 1))) return null
    if (char === "'") {
      const end = line.indexOf("'", i + 1)
      if (end < 0) return null
      word += line.slice(i + 1, end)
      quoted = true
      i = end
    } else if (char === '"') {
      let end = i + 1
      while (end < line.length && line[end] !== '"') end += line[end] === '\\' ? 2 : 1
      if (end >= line.length) return null
      const inner = line.slice(i + 1, end)
      if (/\$(?:\\\n)*\(|`/.test(inner)) return null
      word += inner.replace(/\\(?:\n|(.))/g, '$1')
      quoted = true
      i = end
    } else if (char === '\\') {
      if (next !== '\n') word += next ?? ''
      i++
    } else if (char === '&' && (redirect === '<' || redirect === '>') && !word && !quoted) {
      redirect += '&'
    } else if (char === '<' || char === '>' || (char === '&' && next === '>')) {
      if (/^\d+$/.test(word) && !quoted) word = ''
      else endWord()
      if (char === '&') i++
      redirect = char === '<' ? '<' : '>'
    } else if (char === ';' || char === '|' || char === '&' || char === '\n') {
      if (!endCommand()) return null
      if ((char === '|' || char === '&') && next === char) i++
    } else if (char === ' ' || char === '\t') {
      endWord()
    } else if (char === '#' && !word && !quoted) {
      while (i + 1 < line.length && line[i + 1] !== '\n') i++
    } else {
      word += char
    }
  }
  return endCommand() ? commands : null
}

function lexicalPath(path: string, worktree: string): string | null {
  if (path.startsWith('~') || path.startsWith('$')) return null
  const parts: string[] = []
  for (const part of (path.startsWith('/') ? path : `${worktree}/${path}`).split('/')) {
    if (part === '..') parts.pop()
    else if (part && part !== '.') parts.push(part)
  }
  return `/${parts.join('/')}`
}

function isInside(path: string, worktree: string): boolean {
  if (NULL_DEVICES.has(path)) return true
  const root = lexicalPath(worktree, '/')
  const resolved = lexicalPath(path, worktree)
  return (
    resolved !== null && root !== null && (resolved === root || resolved.startsWith(`${root}/`))
  )
}

function looksLikePath(word: string): boolean {
  return /^[/~$]/.test(word) || word.split('/').includes('..')
}

interface PatternFlags {
  pattern: readonly string[]
  // A `value` letter takes the rest of its word or the next word, a `suffix` letter only the rest.
  value: readonly string[]
  suffix?: readonly string[]
  // A long flag that makes every operand a path.
  pathsOnly?: string
  // Long flags whose separate value names no file.
  longValue?: readonly string[]
  // A `value` letter that takes `name=value`. Only a value with `..` counts as a path: `FS=/` names
  // no file.
  assign?: string
}

const PATTERN_FLAGS: Partial<Record<string, PatternFlags>> = {
  grep: {
    pattern: ['-e', '--regexp'],
    value: ['A', 'B', 'C', 'd', 'D', 'm']
  },
  rg: {
    pattern: ['-e', '--regexp'],
    value: ['A', 'B', 'C', 'E', 'g', 'j', 'M', 'm', 'r', 't', 'T'],
    pathsOnly: '--files',
    longValue: ['--glob', '--iglob', '--path-separator']
  },
  sed: {
    pattern: ['-e', '--expression'],
    value: [],
    suffix: ['i', 'I', 'l']
  },
  awk: { pattern: [], value: ['F', 'v'], assign: 'v' }
}

function candidatePaths(args: string[], skipFirst: boolean, spec?: PatternFlags): string[] {
  const paths: string[] = []
  let inFlags = true
  let patternGiven = false
  let pending: 'value' | 'file' | 'assign' | null = null
  const operands: string[] = []
  for (const arg of args) {
    if (pending) {
      if (pending === 'file') paths.push(arg)
      if (pending === 'assign') {
        const value = arg.slice(arg.indexOf('=') + 1)
        if (value.split('/').includes('..')) paths.push(value)
      }
      pending = null
      continue
    }
    if (inFlags && arg === '--') {
      // Other programs pass what follows on, as in `npm test -- --outputFile=/tmp/report.json`.
      inFlags = !spec
      continue
    }
    if (inFlags && arg.startsWith('--')) {
      const eq = arg.indexOf('=')
      const name = eq === -1 ? arg : arg.slice(0, eq)
      const value = eq === -1 ? null : arg.slice(eq + 1)
      if (name === spec?.pathsOnly) {
        patternGiven = true
      } else if (spec?.pattern.includes(name)) {
        patternGiven = true
        if (value === null) pending = 'value'
      } else if (spec && name === '--file') {
        patternGiven = true
        if (value !== null) paths.push(value)
        else pending = 'file'
      } else if (value !== null) {
        paths.push(value)
      } else if (spec?.longValue?.includes(name)) {
        pending = 'value'
      }
      continue
    }
    if (inFlags && arg.startsWith('-') && arg.length > 1) {
      let handled = false
      if (spec) {
        for (let i = 1; i < arg.length; i++) {
          const ch = arg[i]
          if (ch === 'e' && spec.pattern.includes('-e')) {
            patternGiven = true
            if (i === arg.length - 1) pending = 'value'
            handled = true
            break
          }
          if (ch === 'f') {
            patternGiven = true
            const rest = arg.slice(i + 1)
            if (rest.length > 0) paths.push(rest.startsWith('=') ? rest.slice(1) : rest)
            else pending = 'file'
            handled = true
            break
          }
          if (spec.suffix?.includes(ch)) break
          if (spec.value.includes(ch)) {
            if (i === arg.length - 1) pending = ch === spec.assign ? 'assign' : 'value'
            break
          }
        }
      }
      if (!handled) {
        const eq = arg.indexOf('=')
        if (eq !== -1) paths.push(arg.slice(eq + 1))
      }
      continue
    }
    operands.push(arg)
  }
  return [...paths, ...(skipFirst && !patternGiven ? operands.slice(1) : operands)]
}

function reachesOutside(
  program: string,
  args: string[],
  writes: string[],
  worktree: string
): boolean {
  const skipFirst = PATTERN_FIRST.has(program)
  const paths = [...candidatePaths(args, skipFirst, PATTERN_FLAGS[program]), ...writes]
  return paths.some((word) => looksLikePath(word) && !isInside(word, worktree))
}

// Script names are matched whole, so a "test-and-deploy" or a "build:publish" is not taken for a test
// or a build.
function scriptRisk(script: string | undefined): Risk {
  if (!script || /publish|deploy|release|push/.test(script)) return UNKNOWN
  if (/^(build|format|fix)(:[\w-]+)?$|^[\w-]+:fix$/.test(script)) return LOCAL
  if (/^test(:[\w-]+)?$/.test(script)) return safe('tests')
  if (/^(lint|typecheck|type-check|check|tsc)(:[\w-]+)?$/.test(script)) return safe('checks')
  return UNKNOWN
}

function packageRisk(args: string[]): Risk {
  const [sub, ...rest] = args.filter((arg) => !arg.startsWith('-'))
  if (sub === undefined) return outside('network')
  if (sub === 'test' || sub === 't') return safe('tests')
  if (sub === 'publish') return outside('publishes')
  if (PACKAGE_NETWORK.has(sub)) return outside('network')
  if (sub === 'ls' || sub === 'list') return safe('reads')
  if (sub === 'run' || sub === 'run-script') return scriptRisk(rest[0])
  return scriptRisk(sub)
}

// Short flags of a git command whose value is glued to them or is the next word.
const GIT_VALUE_FLAGS: Partial<Record<string, string>> = {
  branch: 'u',
  checkout: 'bB',
  restore: 's',
  switch: 'cC',
  tag: 'mFu'
}

// The words up to `--` with grouped flags apart and without the values: -qf is -q -f, -bfix is -b.
function gitWords(sub: string, options: string[]): string[] {
  const takesValue = GIT_VALUE_FLAGS[sub] ?? ''
  const words: string[] = []
  for (let i = 0; i < options.length; i++) {
    const option = options[i]
    if (!/^-\w/.test(option)) {
      words.push(option)
      if (option === '--') break
      if (option === '--sort' || option === '--message') i++
      continue
    }
    for (let at = 1; at < option.length; at++) {
      words.push(`-${option[at]}`)
      if (!takesValue.includes(option[at])) continue
      if (at === option.length - 1) i++
      break
    }
  }
  return words
}

// Throws away uncommitted work, or a ref or reflog entries of the repository every worktree shares.
function gitDiscards(sub: string, options: string[]): boolean {
  const words = gitWords(sub, options)
  const has = (...flags: string[]): boolean => words.some((word) => flags.includes(word))
  switch (sub) {
    case 'clean':
    case 'rm':
      return true
    case 'reset':
      return has('--hard')
    case 'checkout':
      return (
        has('--', '.', '-f', '--force', '-p', '--patch', '--ours', '--theirs') ||
        options.filter((option) => !option.startsWith('-')).length > 1
      )
    case 'switch':
      return has('-f', '--force', '--discard-changes')
    case 'restore':
      return !has('--staged', '-S') || has('--worktree', '-W')
    case 'stash':
      return options[0] === 'drop' || options[0] === 'clear'
    case 'reflog':
      return ['expire', 'delete', 'drop'].includes(options[0])
    case 'branch':
      return has('-d', '-D', '--delete', '-f', '--force')
    case 'tag':
      return has('-d', '--delete')
    default:
      return false
  }
}

function gitSettingNamesProgram(name: string): boolean {
  const parts = name.toLowerCase().split('.')
  return parts[0] === 'pager' || GIT_PROGRAM_SETTINGS.has(parts[parts.length - 1])
}

// Whether a value can name neither a program nor a file.
function isInert(name: string, value: string): boolean {
  return (PATH_NAME.test(name) ? INERT_PATH_VALUE : INERT_SETTING_VALUE).test(value)
}

function gitSettingRunsProgram(setting: string): boolean {
  const [name] = setting.split('=', 1)
  return gitSettingNamesProgram(name) && !isInert(name, setting.slice(name.length + 1))
}

// `grep` only: in `diff` and `log` -O names an order file.
function grepOpensProgram(options: string[]): boolean {
  for (let i = 0; i < options.length && options[i] !== '--'; i++) {
    if (GREP_OPENS_IN_PROGRAM.test(options[i])) return true
    // The word after a lone -e is the text searched for.
    if (/^-[^-efABCm]*e$/.test(options[i])) i++
  }
  return false
}

// `words` come from `gitWords`.
function gitWritesOutput(words: string[]): boolean {
  return words.some((word, i) => {
    const target = word === '--output' ? words[i + 1] : /^--output=(.*)/s.exec(word)?.[1]
    return target !== undefined && !NULL_DEVICES.has(target)
  })
}

function gitRisk(args: string[]): Risk {
  const rest = [...args]
  let runsProgram = false
  while (rest[0]?.startsWith('-')) {
    const takesNext = ['-C', '-c', '--config-env'].includes(rest[0])
    const [flag, value = ''] = rest.splice(0, takesNext ? 2 : 1)
    if (flag === '-c') runsProgram ||= gitSettingRunsProgram(value)
    // `name=VARIABLE`: the value cannot be read, and a name may hold `=`.
    const fromEnv = /^--config-env[= ](.*)=/s.exec(`${flag} ${value}`)
    if (fromEnv) runsProgram ||= gitSettingNamesProgram(fromEnv[1])
  }
  const [sub, ...options] = rest
  if (sub === undefined) return UNKNOWN
  if (sub === 'push') return outside('publishes')
  if (gitDiscards(sub, options)) return outside('deletes')
  if (GIT_NETWORK.has(sub)) return outside('network')
  if (runsProgram) return UNKNOWN
  // `grep` has no --output, so it is answered before the words are read for one.
  if (sub === 'grep') return grepOpensProgram(options) ? UNKNOWN : safe('history')
  const words = gitWords(sub, options)
  const historyRisk = gitWritesOutput(words) ? LOCAL : safe('history')
  if (GIT_HISTORY.has(sub)) return historyRisk
  const end = options.indexOf('--')
  // A name after `--` is still a name to create.
  const listing =
    words.every((word) => /^-(?![dDmMu]$)/.test(word)) && (end === -1 || end === options.length - 1)
  if ((sub === 'branch' || sub === 'tag' || sub === 'remote') && listing) return safe('history')
  if (sub === 'stash' && (options[0] === 'list' || options[0] === 'show')) return historyRisk
  return GIT_LOCAL.has(sub) ? LOCAL : UNKNOWN
}

function toolRisk(program: string, args: string[]): Risk {
  if (TEST_RUNNERS.has(program)) return safe('tests')
  if (program === 'playwright') return args[0] === 'test' ? safe('tests') : UNKNOWN
  if (program === 'go' || program === 'cargo') return args[0] === 'test' ? safe('tests') : UNKNOWN
  if (program === 'tsc') return args.includes('--noEmit') ? safe('checks') : LOCAL
  if (program === 'eslint') return args.includes('--fix') ? LOCAL : safe('checks')
  if (program === 'prettier') {
    if (args.some((arg) => arg === '--write' || arg === '-w')) return LOCAL
    return args.some((arg) => ['--check', '-c', '--list-different', '-l'].includes(arg))
      ? safe('checks')
      : safe('reads')
  }
  return UNKNOWN
}

// A sed script that only prints, deletes from its output or substitutes. Its e and w commands and
// flags run commands and write files, so anything outside this grammar is not read.
const SED_ADDRESS = String.raw`(?:\d+(?:~\d+)?|\$|/(?:[^/\\]|\\.)*/[IM]?)`

function sedCommand(group: number): string {
  const delimiter = `\\${group}`
  const part = String.raw`(?:(?!` + delimiter + String.raw`)[^\\\n]|\\.)*`
  return (
    String.raw`\s*(?:${SED_ADDRESS}(?:,${SED_ADDRESS})?)?\s*!?\s*(?:s([^\\\n\s])` +
    part +
    delimiter +
    part +
    delimiter +
    String.raw`[gpiImM\d]*|[pdqQ=lnNPDgGhHx])\s*`
  )
}

const SED_READS = new RegExp(`^${sedCommand(1)}(?:[;\n]${sedCommand(2)})*;?\\s*$`)

function sedRisk(args: string[]): Risk {
  const scripts: string[] = []
  const operands: string[] = []
  let inPlace = false
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (arg.startsWith('--in-place')) inPlace = true
    else if (arg === '--expression') scripts.push(args[++i] ?? '')
    else if (arg.startsWith('--expression=')) scripts.push(arg.slice('--expression='.length))
    else if (arg.startsWith('--file') || /^-[^-]*f/.test(arg)) return UNKNOWN
    else if (arg.startsWith('--')) continue
    else if (/^-./.test(arg)) {
      const flags = arg.slice(1)
      // `I` is the in-place flag of BSD sed. What follows -e is the script, not flags.
      if (/^[^e]*[iI]/.test(flags)) inPlace = true
      const script = flags.indexOf('e')
      if (script >= 0) scripts.push(flags.slice(script + 1) || (args[++i] ?? ''))
    } else operands.push(arg)
  }
  if (scripts.length === 0) scripts.push(operands.find((operand) => operand !== '') ?? '')
  if (!scripts.every((script) => SED_READS.test(script))) return UNKNOWN
  return inPlace ? LOCAL : safe('reads')
}

function programRisk(program: string, args: string[]): Risk {
  if (program === 'sudo') return outside('elsewhere')
  if (program === 'cd' && args.length === 0) return outside('elsewhere')
  if (program === 'npx' || program === 'bunx') {
    const [tool, ...rest] = args.filter((arg) => !['-y', '--yes', '--no-install'].includes(arg))
    return tool === undefined ? UNKNOWN : toolRisk(tool, rest)
  }
  if (PACKAGE_MANAGERS.has(program)) return packageRisk(args)
  if (program === 'git') return gitRisk(args)
  if (program === 'gh') {
    const [area, action] = args
    return ['pr', 'release', 'gist', 'repo', 'issue'].includes(area ?? '') &&
      GH_PUBLISH_ACTIONS.has(action ?? '')
      ? outside('publishes')
      : outside('network')
  }
  if (program === 'pip' || program === 'pip3') return outside('network')
  if (DELETERS.has(program)) return outside('deletes')
  if (NETWORK.has(program)) return outside('network')
  if (program === 'find') {
    if (args.includes('-delete')) return outside('deletes')
    if (args.some((arg) => ['-exec', '-execdir', '-ok', '-okdir'].includes(arg))) return UNKNOWN
    return args.some((arg) => arg.startsWith('-fprint') || arg === '-fls') ? LOCAL : safe('reads')
  }
  if (program === 'sed') return sedRisk(args)
  if (program === 'sort')
    return args.some((arg) => /^-[^-]*o/.test(arg) || arg.startsWith('--output'))
      ? LOCAL
      : safe('reads')
  if (program === 'rg')
    return args.some((arg) => arg === '--pre' || arg.startsWith('--pre=')) ? UNKNOWN : safe('reads')
  if (program === 'make') return args[0] === 'test' ? safe('tests') : UNKNOWN
  if (program === 'node') return args[0] === '--test' ? safe('tests') : UNKNOWN
  if (LOCAL_WRITERS.has(program)) return LOCAL
  if (READS.has(program)) return safe('reads')
  return toolRisk(program, args)
}

function readAssignment(word: string, afterEnv = false): Variable | null {
  const [, name, unreadable, value] = ASSIGNMENT.exec(word) ?? []
  if (name) return { name, value: unreadable ? null : value }
  const [, envName, envValue] = (afterEnv && ENV_ASSIGNMENT.exec(word)) || []
  return envName ? { name: envName, value: envValue } : null
}

// Takes `env`, `time` and the variables off the front of a command.
function splitPrefix(words: string[]): {
  variables: Variable[]
  viaEnv: boolean
  command: string[]
} {
  const variables: Variable[] = []
  let viaEnv = false
  let at = 0
  for (; at < words.length; at++) {
    let word = words[at]
    if (word === 'env') viaEnv = true
    else if (word !== 'time') {
      // `env` takes separate words, so no subscript spans them there.
      if (!viaEnv && SUBSCRIPT_OPENS.test(word) && !SUBSCRIPT_CLOSES.test(word)) {
        const end = words.findIndex((later, i) => i > at && SUBSCRIPT_CLOSES.test(later))
        if (end > at) {
          word = words.slice(at, end + 1).join(' ')
          at = end
        }
      }
      const variable = readAssignment(word, viaEnv)
      if (!variable) break
      variables.push(variable)
    }
  }
  return { variables, viaEnv, command: words.slice(at) }
}

// Whether the variable can make the line run another program, read other settings or write a file.
// Behind `env` a built-in's name is a program like any other, and `env` itself is looked up.
function changesWhatRuns(program: string, viaEnv: boolean, { name, value }: Variable): boolean {
  if (!viaEnv && (!program || BUILTINS.has(program))) return false
  // zsh ties `path` to `PATH`.
  if (name === 'PATH' || name === 'path') return true
  if (PACKAGE_MANAGERS.has(program) || TEST_RUNNERS.has(program) || CODE_STARTERS.has(program))
    return (
      name === 'NODE_OPTIONS' &&
      (value === null || NODE_LOADS_FILE.test(value) || TAKES_OTHER_VALUE.test(value))
    )
  return !HARMLESS_VARIABLE.test(name) && (value === null || !isInert(name, value))
}

// Whether a built-in takes one of its words as a variable's name or as a number, and so evaluates a
// subscript in it.
function evaluatesSubscript(program: string, args: string[]): boolean {
  const named = (word: string): boolean => ARITHMETIC_WORD.test(word)
  const counted = (word: string): boolean => SUBSCRIPT_IN_EXPRESSION.test(word)
  if (program === 'export') return args.some((arg) => EXPORTS_NUMBER.test(arg) || named(arg))
  if (program === 'test')
    return args.some(
      (arg, i) => (args[i - 1] === '-v' && named(arg)) || (args[i - 1] === '-t' && counted(arg))
    )
  if (program !== 'printf') return false
  const variable = args[0]?.startsWith('-v') ? args.slice(0, 2) : []
  if (variable.some((arg) => named(arg.replace(/^-v/, '')))) return true
  const format = args.findIndex((arg) => NUMERIC_CONVERSION.test(arg.replaceAll('%%', '')))
  return format >= 0 && args.slice(format + 1).some(counted)
}

// `carried` holds the variables earlier commands of the line left set, and takes this one's.
function simpleRisk({ words, writes }: SimpleCommand, worktree: string, carried: Variable[]): Risk {
  const { variables, viaEnv, command } = splitPrefix(words)
  const [path, ...args] = command
  const program = path?.split('/').pop() ?? ''
  const inEffect = [...carried, ...variables]
  if (!program || program === 'export') {
    // Only `export` has words here, and each one names a variable.
    const exported = args
      .filter((arg) => !arg.startsWith('-'))
      .map((arg) => readAssignment(arg) ?? { name: arg, value: null })
    carried.push(...variables, ...exported)
  }
  const own = program ? programRisk(program, args) : safe('reads')
  const away = reachesOutside(program, args, writes, worktree)
  if (own.level === 'outside') return away ? outside(...own.reasons, 'elsewhere') : own
  if (away) return outside('elsewhere')
  if (inEffect.some((variable) => changesWhatRuns(program, viaEnv, variable))) return UNKNOWN
  const prefix = words.slice(0, words.length - command.length)
  if (prefix.some((word) => ARITHMETIC_WORD.test(word)) || evaluatesSubscript(program, args))
    return UNKNOWN
  // To another program `a[$(` is a pattern or plain text.
  if ((!program || BUILTINS.has(program)) && words.some((word) => SUBSCRIPT_RUNS.test(word)))
    return UNKNOWN
  return writes.some((target) => !NULL_DEVICES.has(target)) && own.level === 'safe' ? LOCAL : own
}

function combine(risks: Risk[]): Risk {
  const reasons = new Set(risks.flatMap((risk) => (risk.level === 'outside' ? risk.reasons : [])))
  if (reasons.size) return outside(...REASON_ORDER.filter((reason) => reasons.has(reason)))
  if (risks.length === 0 || risks.some((risk) => risk.level === 'unknown')) return UNKNOWN
  if (risks.some((risk) => risk.level === 'local')) return LOCAL
  const kinds = new Set(risks.flatMap((risk) => (risk.level === 'safe' ? [risk.kind] : [])))
  return safe(SAFE_ORDER.find((kind) => kinds.has(kind)) ?? 'reads')
}

export function commandRisk(command: string, worktree: string): Risk {
  const commands = parseCommandLine(command)
  if (commands === null) return UNKNOWN
  const carried: Variable[] = []
  return combine(commands.map((simple) => simpleRisk(simple, worktree, carried)))
}

// A request that is not a shell command, judged by its kind and the files it names.
export function requestRisk(
  kind: string | null,
  paths: string[],
  worktree: string,
  platform: Platform
): Risk {
  if (kind === 'delete') return outside('deletes')
  if (kind === 'fetch') return outside('network')
  if (kind !== 'read' && kind !== 'search' && kind !== 'edit' && kind !== 'move') return UNKNOWN
  if (paths.length === 0) return kind === 'search' ? safe('reads') : UNKNOWN
  const inside = (path: string): boolean =>
    platform === 'windows'
      ? !/^[~$%]/.test(path) && isWithin(pathIn(worktree, path, platform), worktree, platform)
      : isInside(path, worktree)
  if (!paths.every(inside)) return outside('elsewhere')
  return kind === 'read' || kind === 'search' ? safe('reads') : LOCAL
}

export function riskLine(risk: Risk, agent: string): string {
  switch (risk.level) {
    case 'safe':
      return t(`risk.safe.${risk.kind}`)
    case 'local':
      return t('risk.local')
    case 'outside':
      return t('risk.outside', {
        what: listNames(risk.reasons.map((reason) => t(`risk.reasons.${reason}`)))
      })
    case 'unknown':
      return t('risk.unknown', { agent })
  }
}
