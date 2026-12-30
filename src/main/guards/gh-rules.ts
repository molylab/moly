import { tEnglish } from '../../renderer/src/strings/english'
import type { Platform } from '../../shared/platform'
import { folderMatches } from './folder-rules'
import { envValue, inSession, type GuardEnv, type Refusal } from './guard-env'

export interface GhCall {
  command: string
  subcommand: string
  requestPath: string
  showToken: boolean
  unreadable: boolean
  graphqlQueries: string[]
  opaqueBody: boolean
}

// The letter of each gh api flag that takes a value.
const API_LETTERS = new Map([
  ['X', '--method'],
  ['F', '--field'],
  ['f', '--raw-field'],
  ['H', '--header'],
  ['q', '--jq'],
  ['t', '--template'],
  ['p', '--preview']
])

const API_VALUE_FLAGS = new Set([...API_LETTERS.values(), '--hostname', '--input', '--cache'])

const STORED_LOGIN_COMMANDS = new Set([
  'token',
  'switch',
  'login',
  'logout',
  'refresh',
  'setup-git'
])

// -h takes the rest of its argument as the host.
const SHOWS_TOKEN = /^(?:-[^-h=]*t|--show-token(?:=|$))/

// A flag on its own; gh counts bytes, so a character outside ASCII makes it a group.
const LONE_FLAG = /^-(?:[^-=\u0080-\uffff]|-[^=]+)$/

// Node shows a broken byte as U+FFFD, so whether gh takes the next word after it cannot be told here.
const UNREADABLE_FLAG = '-\ufffd'

// A bracket that is not closed ends the name for gh: query[=x is query=x.
const QUERY_FIELD = /^query(?:\[[^\]=]*)?=/

// gh looks for its command before it knows that command's flags. A flag on its own takes the next word
// unless gh knows by then that it has no value; one with "=" and grouped letters take none.
function splitCommand(
  args: readonly string[],
  withoutValue: readonly string[]
): { name: string; rest: string[] } {
  for (let i = 0; i < args.length; i++) {
    if (LONE_FLAG.test(args[i]) && !withoutValue.includes(args[i])) i++
    else if (args[i] !== '' && !args[i].startsWith('-'))
      return { name: args[i], rest: args.toSpliced(i, 1) }
  }
  return { name: '', rest: [...args] }
}

// A flag of gh api that takes a value, with the value when it is in the same argument: -ifx and -if=x
// are both -i and -f with x.
function apiFlag(arg: string): { name: string; value?: string } | null {
  if (arg.startsWith('--')) {
    const [name] = arg.split('=', 1)
    if (!API_VALUE_FLAGS.has(name)) return null
    return name === arg ? { name } : { name, value: arg.slice(name.length + 1) }
  }
  for (let i = 1; i < arg.length && arg[i] !== '='; i++) {
    const name = API_LETTERS.get(arg[i])
    if (name === undefined) continue
    const rest = arg.slice(i + 1)
    return rest === '' ? { name } : { name, value: rest.replace(/^=/, '') }
  }
  return null
}

function readApi(
  args: readonly string[]
): Pick<GhCall, 'requestPath' | 'graphqlQueries' | 'opaqueBody'> {
  const words: string[] = []
  const graphqlQueries: string[] = []
  let opaqueBody = false
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--') {
      words.push(...args.slice(i + 1))
      break
    }
    if (!args[i].startsWith('-')) {
      words.push(args[i])
      continue
    }
    const flag = apiFlag(args[i])
    if (!flag) continue
    const { name, value = args[++i] ?? '' } = flag
    if (name === '--input') opaqueBody = true
    if ((name !== '--field' && name !== '--raw-field') || !QUERY_FIELD.test(value)) continue
    const query = value.slice(value.indexOf('=') + 1)
    if (name === '--field' && query.startsWith('@')) opaqueBody = true
    else graphqlQueries.push(query)
  }
  return { requestPath: words.find((word) => word !== '') ?? '', graphqlQueries, opaqueBody }
}

export function parseGh(args: readonly string[]): GhCall {
  const { name: command, rest } = splitCommand(args, ['--help', '--version'])
  return {
    command,
    subcommand: splitCommand(rest, ['--help']).name,
    showToken: rest.some((arg) => SHOWS_TOKEN.test(arg)),
    unreadable: args.includes(UNREADABLE_FLAG),
    ...readApi(command === 'api' ? rest : [])
  }
}

// Spans path segments: repos/o/r/pulls/1/x/merge is a merge too.
const PULL_MERGE = /\/pulls\/[0-9].*\/merge$/s
const GRAPHQL_PULL_MERGE = /\b(?:mergePullRequest|enablePullRequestAutoMerge|enqueuePullRequest)\b/
const GRAPHQL_BRANCH_MERGE = /\bmergeBranch\b/

// An encoded ? or # is part of the path, so only the raw ones end it.
function normalizeApiPath(raw: string): string {
  let path = raw.replace(/[?#].*$/s, '')
  for (let i = 0; i < 3; i++) {
    let decoded: string
    try {
      decoded = decodeURIComponent(path)
    } catch {
      break
    }
    if (decoded === path) break
    path = decoded
  }
  return path.replace(/\/+/g, '/').replace(/\/+$/, '').toLowerCase()
}

function isGraphqlPath(path: string): boolean {
  return path === 'graphql' || path.endsWith('/graphql')
}

export function ghRefusal(call: GhCall, env: GuardEnv, platform: Platform): Refusal | null {
  const refused: Refusal = { code: 1, message: tEnglish('isolation.refused') }
  if (call.unreadable) return refused
  const session = inSession(env)
  if (session) {
    if (envValue(env, 'GH_TOKEN') === '') return refused
    if (!folderMatches('GH_CONFIG_DIR', env, platform)) return refused
    if (call.command === 'auth') {
      if (STORED_LOGIN_COMMANDS.has(call.subcommand)) return refused
      if (call.subcommand === 'status' && call.showToken) return refused
    }
  }
  const policy = envValue(env, 'MOLY_MERGE_POLICY') || 'pr'
  if (
    (policy === 'manual' || policy === 'pr') &&
    call.command === 'pr' &&
    call.subcommand === 'merge'
  )
    return { code: 1, message: tEnglish('mergeGuards.prMerge', { policy }) }
  if (call.command === 'api' && policy !== 'direct') {
    const path = normalizeApiPath(call.requestPath)
    const queries = isGraphqlPath(path) ? call.graphqlQueries : []
    const apiMerge: Refusal = { code: 1, message: tEnglish('mergeGuards.apiMerge', { policy }) }
    if (path.endsWith('/merges') || queries.some((query) => GRAPHQL_BRANCH_MERGE.test(query)))
      return apiMerge
    if (policy !== 'pr-auto') {
      if (PULL_MERGE.test(path) || queries.some((query) => GRAPHQL_PULL_MERGE.test(query)))
        return apiMerge
      if (isGraphqlPath(path) && call.opaqueBody)
        return { code: 1, message: tEnglish('mergeGuards.unseenQuery', { policy }) }
    }
  }
  return null
}
