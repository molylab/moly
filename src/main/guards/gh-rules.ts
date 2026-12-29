import { tEnglish } from '../../renderer/src/strings/english'
import type { Platform } from '../../shared/platform'
import { folderMatches } from './folder-rules'
import { envValue, inSession, type GuardEnv, type Refusal } from './guard-env'

export interface GhCall {
  command: string
  subcommand: string
  requestPath: string
  showToken: boolean
  graphqlQueries: string[]
  opaqueBody: boolean
}

const VALUE_FLAGS = new Set([
  '-R',
  '--repo',
  '--hostname',
  '-X',
  '--method',
  '-F',
  '--field',
  '-f',
  '--raw-field',
  '-H',
  '--header',
  '--input',
  '-q',
  '--jq',
  '-t',
  '--template',
  '--cache',
  '-p',
  '--preview'
])

const STORED_LOGIN_COMMANDS = new Set([
  'token',
  'switch',
  'login',
  'logout',
  'refresh',
  'setup-git'
])

const RAW_FIELD_FLAGS = new Set(['-f', '--raw-field'])
const TYPED_FIELD_FLAGS = new Set(['-F', '--field'])

function recordField(call: GhCall, field: string, typed: boolean): void {
  const eq = field.indexOf('=')
  if (eq === -1) return
  const key = field.slice(0, eq)
  const value = field.slice(eq + 1)
  if (key !== 'query') return
  if (typed && value.startsWith('@')) call.opaqueBody = true
  else call.graphqlQueries.push(value)
}

function shortFlagValue(arg: string): string {
  const rest = arg.slice(2)
  return rest.startsWith('=') ? rest.slice(1) : rest
}

function attachedField(arg: string): { value: string; typed: boolean } | null {
  if (arg.startsWith('--raw-field='))
    return { value: arg.slice('--raw-field='.length), typed: false }
  if (arg.startsWith('--field=')) return { value: arg.slice('--field='.length), typed: true }
  if (arg.startsWith('-f') && arg.length > 2) return { value: shortFlagValue(arg), typed: false }
  if (arg.startsWith('-F') && arg.length > 2) return { value: shortFlagValue(arg), typed: true }
  return null
}

// "Not set yet" is the empty string, so an empty argument leaves the slot open for the next one.
export function parseGh(args: readonly string[]): GhCall {
  const call: GhCall = {
    command: '',
    subcommand: '',
    requestPath: '',
    showToken: false,
    graphqlQueries: [],
    opaqueBody: false
  }
  let skip = false
  let pendingField: 'raw' | 'typed' | null = null
  let positional = false
  for (const arg of args) {
    // Seen before the skipping below, which reads -t as --template's value flag.
    if (arg === '-t' || arg === '--show-token' || arg.startsWith('--show-token='))
      call.showToken = true
    if (pendingField) {
      recordField(call, arg, pendingField === 'typed')
      pendingField = null
      continue
    }
    if (skip) {
      skip = false
      continue
    }
    if (!positional) {
      if (arg === '--') {
        positional = true
        continue
      }
      if (arg === '--input') {
        call.opaqueBody = true
        skip = true
        continue
      }
      if (arg.startsWith('--input=')) {
        call.opaqueBody = true
        continue
      }
      if (RAW_FIELD_FLAGS.has(arg)) {
        pendingField = 'raw'
        continue
      }
      if (TYPED_FIELD_FLAGS.has(arg)) {
        pendingField = 'typed'
        continue
      }
      const field = attachedField(arg)
      if (field) {
        recordField(call, field.value, field.typed)
        continue
      }
      if (VALUE_FLAGS.has(arg)) {
        skip = true
        continue
      }
      if (arg.startsWith('-')) continue
    }
    if (call.command === '') call.command = arg
    else if ((call.command === 'pr' || call.command === 'auth') && call.subcommand === '')
      call.subcommand = arg
    else if (call.command === 'api' && call.requestPath === '') call.requestPath = arg
  }
  return call
}

// Spans path segments: repos/o/r/pulls/1/x/merge is a merge too.
const PULL_MERGE = /\/pulls\/[0-9].*\/merge$/s
const GRAPHQL_PULL_MERGE = /\b(?:mergePullRequest|enablePullRequestAutoMerge|enqueuePullRequest)\b/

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
    path = decoded.replace(/[?#].*$/s, '')
  }
  return path.replace(/\/+/g, '/').replace(/\/+$/, '').toLowerCase()
}

function isGraphqlPath(path: string): boolean {
  return path === 'graphql' || path.endsWith('/graphql')
}

export function ghRefusal(call: GhCall, env: GuardEnv, platform: Platform): Refusal | null {
  const refused: Refusal = { code: 1, message: tEnglish('isolation.refused') }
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
    const apiMerge: Refusal = { code: 1, message: tEnglish('mergeGuards.apiMerge', { policy }) }
    if (path.endsWith('/merges')) return apiMerge
    if (policy !== 'pr-auto') {
      if (PULL_MERGE.test(path)) return apiMerge
      if (
        isGraphqlPath(path) &&
        (call.opaqueBody || call.graphqlQueries.some((query) => GRAPHQL_PULL_MERGE.test(query)))
      )
        return apiMerge
    }
  }
  return null
}
