// Redaction reads 2 MiB logs, so every shape must stay linear: an open-ended repeat ends its shape, and
// one that must be followed by something is bounded or stops at a character it cannot cross.
// The first shape that matches wins, so a longer shape stands before one that would cut it short.
function tokenPattern(preview: boolean): RegExp {
  // The settings preview hides some keys from 6 characters, which in logs and uploads would take words.
  const from = (min: number): string => String.raw`[\w-]{${preview ? 6 : min},}`
  const shapes = [
    // GitHub's installation token is `ghs_APPID_JWT`.
    String.raw`\bghs_[A-Za-z0-9]{1,64}_eyJ[\w-]{1,2048}\.[\w-]+\.[\w-]+`,
    String.raw`\bgh[pousr]_${from(16)}`,
    String.raw`\bgithub_pat_${from(16)}`,
    String.raw`\bsk-${from(20)}`,
    String.raw`\bxai-${from(16)}`,
    String.raw`\bxox[abpr]-${from(10)}`,
    // `xoxo-` and a short word is a sign-off, so these letters never use the preview's minimum.
    String.raw`\bxox[eos]-[\w-]{10,}`,
    String.raw`\blin_(?:api|oauth)_${from(16)}`,
    // A Linear API key is found inside a longer word too.
    String.raw`lin_api_[A-Za-z0-9]{20,}`,
    String.raw`\bnpm_[A-Za-z0-9]{36,}`,
    String.raw`\b(?:AKIA|ASIA)[A-Z0-9]{16}\b`,
    // A routable GitLab token goes on with an optional version and a length-and-checksum part.
    String.raw`\bglpat-[\w-]{20,}(?:(?:\.[0-9a-z]{2})?\.[0-9a-z]{9}\b)?`,
    String.raw`\bhf_[A-Za-z0-9]{30,}`,
    String.raw`\bAIza[\w-]{35,}`,
    String.raw`\bATATT[\w-]{20,}(?:=[A-Za-z0-9=]*)?`
  ]
  return new RegExp(shapes.join('|'), 'g')
}

// Both carry the g flag: use them with replace(), matchAll() or search(), which do not depend on lastIndex.
export const TOKEN = tokenPattern(false)
export const PREVIEW_TOKEN = tokenPattern(true)
