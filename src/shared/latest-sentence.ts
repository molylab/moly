import { t } from '../renderer/src/strings/t'
import { endsWithQuestionMark } from './question-mark'

export function stripFences(text: string): string {
  return text.replace(/^ {0,3}(`{3,}|~{3,})[^\n]*(?:[\s\S]*?^ {0,3}\1[`~]*[ \t]*$|[\s\S]*)/gmu, ' ')
}

export function plainText(reply: string): string {
  return stripFences(reply)
    .replace(/^\s*(?:[-*+>]|#+|\d+\.)\s+/gmu, '')
    .replace(
      /(?<![\p{L}\p{N}_*])(\*\*|__|\*|_)(?=\S)(.*?\S)\1(?![\p{L}\p{N}_*])/gu,
      (match: string, marker: string, text: string) =>
        marker.startsWith('_') && !text.includes(' ') ? match : text
    )
    .replace(/`/gu, '')
}

// Table rows and divider lines hold no sentence.
const LAYOUT_LINE = /^[ \t]*(?:\|.*|(?:[-*_=][ \t]*){3,})$/gmu

// A code span is matched too, so that a link inside one stays as written. A label may hold one level
// of brackets and an address one level of parentheses.
const CODE_OR_LINK =
  /((`+)(?:(?!\n\n)[\s\S])*?\2)|!?\[((?:[^[\]\n]|\[[^[\]\n]*\])*)\]\((?:[^()\n]|\([^()\n]*\))*\)/gu

// The last plain statement of the reply: markdown marks dropped, a link read as its label, and a
// closing offer such as "Want me to push?" skipped when an earlier sentence exists.
export function latestSentence(reply: string): string {
  const prose = stripFences(reply).replace(LAYOUT_LINE, '').replace(CODE_OR_LINK, '$1$3')
  const plain = plainText(prose)
  const sentences = [...new Intl.Segmenter('en', { granularity: 'sentence' }).segment(plain)]
    .map(({ segment }) => segment.trim())
    .filter(Boolean)
  const statements = sentences.filter((sentence) => !endsWithQuestionMark(sentence))
  return statements.at(-1) ?? sentences.at(-1) ?? ''
}

export function shorten(text: string, max: number): string {
  const chars = Array.from(text.replace(/\s+/gu, ' ').trim())
  if (chars.length <= max) return chars.join('')
  const suffix = t('notifications.ellipsis')
  const prefixLength = max - Array.from(suffix).length
  const prefix = chars.slice(0, prefixLength).join('')
  const cut = chars[prefixLength] === ' ' ? prefix.length : prefix.lastIndexOf(' ')
  return (cut > 0 ? prefix.slice(0, cut) : prefix) + suffix
}
