import { expect, it } from 'vitest'
import { latestSentence, shorten } from '../../src/shared/latest-sentence'
import { t } from '../../src/renderer/src/strings/t'

it('uses the latest plain statement without code or a closing offer', () => {
  expect(latestSentence('First. **Checking the result.** Want more?\n```sh\nsecret\n```')).toBe(
    'Checking the result.'
  )
})

it.each([
  ['Build passed. Want me to deploy?', 'Build passed.'],
  ['Build passed. Want me to deploy？', 'Build passed.'],
  ['构建成功。要部署吗？', '构建成功。'],
  ['نجح البناء. هل تريد النشر؟', 'نجح البناء.'],
  ['Want me to deploy？', 'Want me to deploy？'],
  ['All checks passed. Ready to merge.', 'Ready to merge.']
])('excludes trailing Unicode questions and keeps statements for %j', (reply, expected) => {
  expect(latestSentence(reply)).toBe(expected)
})

it.each([
  ['All tests pass.\n\n| File | Tests |\n| --- | --- |\n| a.ts | 2 |', 'All tests pass.'],
  ['All tests pass.\n\n---', 'All tests pass.'],
  ['All tests pass.\n\n* * *\n', 'All tests pass.'],
  ['Wrote [the report](docs/report.md).', 'Wrote the report.'],
  ['Wrote [page.tsx](app/(shop)/page.tsx:12).', 'Wrote page.tsx.'],
  ['Wrote [app/[id]/page.tsx](app/[id]/page.tsx).', 'Wrote app/[id]/page.tsx.'],
  ['Call `handlers[name](event)` to dispatch.', 'Call handlers[name](event) to dispatch.'],
  ['Ran `npm\nrun x` and wrote [a](b.md) for `y`.', 'run x and wrote a for y.'],
  ['Used ``a`b`` in [x](y.md) and `c`.', 'Used ab in x and c.'],
  ['```ts\na\n\nb\n```\nWrote [a](b.md) for `y`.', 'Wrote a for y.'],
  ['| File |\n| --- |\n| a.ts |', '']
])('reads words, not markdown layout, from %j', (reply, expected) => {
  expect(latestSentence(reply)).toBe(expected)
})

it('shortens at word boundaries, normalizes whitespace and preserves code points', () => {
  const ellipsis = t('notifications.ellipsis')
  expect(shorten('  one\n two  ', 7)).toBe('one two')
  expect(shorten('one two three', 10)).toBe(`one two${ellipsis}`)
  expect(shorten('😀😀😀😀😀', 4)).toBe(`😀😀😀${ellipsis}`)
  expect(shorten('😀😀 next word', 6)).toBe(`😀😀${ellipsis}`)
})
