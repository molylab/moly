// Made-up tokens in each provider's shape, assembled here so no literal looks like a real key.
export const filler = (length: number): string => 'Fake0'.repeat(length).slice(0, length)
const upper = (length: number): string => filler(length).toUpperCase()
const jwt = [`eyJ${filler(20)}`, `eyJ${filler(40)}`, `${filler(20)}-_`].join('.')
const routable = `glpat-${filler(40)}`

export const FAKE_TOKENS: Record<string, string> = {
  npm: `npm_${filler(36)}`,
  awsAccessKey: `AKIA${upper(16)}`,
  awsTemporaryKey: `ASIA${upper(16)}`,
  slackBot: `xoxb-${filler(12)}-${filler(24)}`,
  slackRefresh: `xoxe-1-${filler(40)}`,
  slackSession: `xoxs-${filler(40)}`,
  gitlab: `glpat-${filler(20)}`,
  gitlabRoutable: `${routable}.01.0a1b2c3d4`,
  gitlabRoutableUnversioned: `${routable}.0a1b2c3d4`,
  huggingFace: `hf_${filler(34)}`,
  google: `AIza${filler(33)}-_`,
  atlassian: `ATATT3x${filler(80)}-_${filler(20)}=${upper(8)}`,
  githubInstallation: `ghs_123456_${jwt}`
}

// Each stays as it is in all three places.
export const ORDINARY_TEXT: readonly string[] = [
  'commit 0123456789abcdef0123456789abcdef01234567',
  'session 3f2b8c1e-9a4d-4e6f-8b2a-1c3d5e7f9a0b',
  'data U2VjcmV0cyBzdGF5IG91dA+/aGVsbG8gd29ybGQ=',
  'open hf_model_config.json and AIzawl.png and glpat-notes.md',
  'npm_config_registry npm_lifecycle_event npm_package_version',
  'hf_hub_download with hf_transfer',
  'AKIA is a prefix, ASIAPACIFIC a region, ATATT a word, xoxo a sign-off',
  'the lin_api word and berlin_api_response_handler',
  'xoxo-kisses'
]
