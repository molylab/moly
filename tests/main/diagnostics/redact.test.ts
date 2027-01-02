import { describe, expect, it } from 'vitest'
import { REDACTED, redactSecrets, withoutFolders } from '../../../src/main/diagnostics/redact'
import { FAKE_TOKENS, filler, ORDINARY_TEXT } from '../../fixtures/tokens'

// Made-up secrets in each vendor's documented shape, assembled here so no literal looks like a real key.
const FAKE = {
  anthropic: `sk-ant-api03-${filler(40)}-AA`,
  openai: `sk-proj-${filler(32)}`,
  github: `ghp_${filler(36)}`,
  githubPat: `github_pat_${filler(22)}_${filler(40)}`,
  linear: `lin_api_${filler(40)}`,
  linearOauth: `lin_oauth_${filler(32)}`,
  xai: `xai-${filler(48)}`,
  jwt: ['eyJ' + filler(20), filler(24), filler(16)].join('.')
}

describe('redactSecrets', () => {
  it.each([
    [`start key ${FAKE.anthropic} done`, FAKE.anthropic, 'start key ', ' done'],
    [`OPENAI ${FAKE.openai}`, FAKE.openai, 'OPENAI ', ''],
    [`gh said ${FAKE.github}.`, FAKE.github, 'gh said ', '.'],
    [`pat ${FAKE.githubPat} end`, FAKE.githubPat, 'pat ', ' end'],
    [`linear ${FAKE.linear}`, FAKE.linear, 'linear ', ''],
    [`linear oauth ${FAKE.linearOauth}`, FAKE.linearOauth, 'linear oauth ', ''],
    [`grok ${FAKE.xai}`, FAKE.xai, 'grok ', ''],
    [`jwt ${FAKE.jwt} ok`, FAKE.jwt, 'jwt ', ' ok'],
    ['Authorization: Bearer abc', 'abc', 'Authorization: Bearer ', ''],
    ['fetch https://user:pw@host/x failed', 'pw', 'fetch https://user:', '@host/x failed'],
    ['{"refreshToken": "abc", "id": 1}', 'abc', '{"refreshToken": "', '", "id": 1}'],
    ['ANTHROPIC_API_KEY=abc next', 'abc', 'ANTHROPIC_API_KEY=', ' next'],
    ['cookie: s=1', 's=1', 'cookie: ', ''],
    [
      'author Test User <test.user+moly@example.co.uk> wrote',
      'test.user',
      'author Test User <',
      '> wrote'
    ]
  ])('takes the secret out of %j and keeps the rest', (line, secret, before, after) => {
    const redacted = redactSecrets(line)
    expect(redacted).not.toContain(secret)
    expect(redacted).toBe(`${before}${REDACTED}${after}`)
  })

  it.each(Object.entries(FAKE_TOKENS))('hides a %s token standing alone', (_name, token) => {
    expect(redactSecrets(`error: ${token} rejected`)).toBe(`error: ${REDACTED} rejected`)
  })

  it.each([...ORDINARY_TEXT, 'class sk-button-primary'])('leaves %j as it is', (line) => {
    expect(redactSecrets(line)).toBe(line)
  })

  it.each([
    [`token=${FAKE_TOKENS.gitlab}.${filler(20)}`, `token=${REDACTED}`],
    [`Bearer ${FAKE_TOKENS.npm}.${filler(20)}`, `Bearer ${REDACTED}`],
    [`password=${FAKE_TOKENS.awsAccessKey}-${filler(12)}`, `password=${REDACTED}`],
    [`"password": "${filler(12)}-${FAKE_TOKENS.awsAccessKey}"`, `"password": "${REDACTED}"`]
  ])('hides all of a secret value that only partly looks like a token: %j', (line, expected) => {
    expect(redactSecrets(line)).toBe(expected)
  })

  it.each([
    `sk-proj-${filler(20)}-${filler(70)}`,
    `${FAKE_TOKENS.gitlab}-${filler(70)}`,
    FAKE.github
  ])('hides a whole token before "@" and keeps the host: %j', (token) => {
    expect(redactSecrets(`https://${token}@host.com/x`)).toBe(`https://${REDACTED}@host.com/x`)
  })

  it('redacts a quoted value with spaces and a Basic header named in JSON', () => {
    expect(redactSecrets('{"password": "two words", "authorization": "Basic dXNlcjpwdw=="}')).toBe(
      `{"password": "${REDACTED}", "authorization": "Basic ${REDACTED}"}`
    )
  })

  it.each([
    'C:\\Users\\Олена Test\\molylab',
    'the token expired before the start, so the agent asked again',
    'lin_api_key=',
    'Refused a link at /tmp/task-store/notes'
  ])('leaves %j as it is', (line) => {
    expect(redactSecrets(line)).toBe(line)
  })

  it('redacts a JWT whose payload is longer than any bound', () => {
    const jwt = `eyJ${filler(30)}.${filler(70_000)}.${filler(43)}`
    expect(redactSecrets(`token ${jwt} end`)).toBe(`token ${REDACTED} end`)
  })

  it.each(['npm_', 'hf_', 'AIza', 'ATATT', 'glpat-', 'AKIA', 'xoxb-', 'lin_api_', 'ghs_1_eyJ'])(
    'reads 2 MiB of repeated %s in linear time',
    (prefix) => {
      const started = performance.now()
      for (const joint of ['', '-', '.']) {
        const unit = `${prefix}${joint}`
        redactSecrets(unit.repeat(Math.ceil(2 ** 21 / unit.length)))
      }
      expect(performance.now() - started).toBeLessThan(5000)
    }
  )

  it.each([
    ['base64url', Array.from({ length: 2 ** 21 }, (_, i) => 'Ab-_9z'[i % 6]).join('')],
    ['dotted', 'a.'.repeat(2 ** 20)]
  ])('redacts a 2 MiB %s run in linear time', (_kind, text) => {
    const started = performance.now()
    expect(redactSecrets(text)).toBe(text)
    expect(performance.now() - started).toBeLessThan(5000)
  })
})

describe('withoutFolders', () => {
  it.each([
    ['spawn /Users/ann/.local/bin/grok ENOENT', 'spawn grok ENOENT'],
    ['denied ~/Library/Keychains', 'denied Keychains'],
    ['missing C:\\Users\\ann\\grok.exe', 'missing grok.exe'],
    ['open file:///Users/ann/a.txt', 'open a.txt'],
    ["at '/home/ann/x.js'", "at 'x.js'"],
    ['conflict in src/a.ts', 'conflict in src/a.ts'],
    ['see https://x.ai/docs/start', 'see https://x.ai/docs/start']
  ])('%s', (text, expected) => {
    expect(withoutFolders(text)).toBe(expected)
  })
})
