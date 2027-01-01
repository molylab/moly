// @vitest-environment jsdom
import { createElement } from 'react'
import { expect, it } from 'vitest'
import { RewindButtons } from '../../src/renderer/src/components/aui/ReplyRewind'
import type { RewindTarget } from '../../src/renderer/src/components/aui/use-reply-rewind'
import type { ReplyRewind } from '../../src/renderer/src/reply-rewind'
import { plural, t } from '../../src/renderer/src/strings/t'
import type { KeptReply, RestorePreview } from '../../src/shared/checkpoint'
import { button, click, mockMoly, render } from '../fixtures/dom'

const target = (rewind: Partial<ReplyRewind>): RewindTarget => ({
  rewind: { restore: null, fork: null, files: null, note: null, restored: null, ...rewind },
  taskId: 't1',
  sessionId: 's1',
  chatName: 'Coder',
  turnId: 'r1'
})

it('keeps an open Restore dialog when the chat starts replying and the buttons go', async () => {
  mockMoly({ previewRestore: () => new Promise(() => {}) })
  const { rerender } = render(
    createElement(RewindButtons, { target: target({ restore: 'ready', files: 1 }) })
  )
  await click(button(document.body, t('rewind.restore')))
  rerender(createElement(RewindButtons, { target: target({}) }))
  expect(document.body.textContent).toContain(t('rewind.restoreTitle'))
})

it('says in the Fork dialog why files cannot be restored while this chat replies', async () => {
  mockMoly({})
  render(createElement(RewindButtons, { target: target({ fork: 'ready' }) }))
  await click(button(document.body, t('rewind.fork')))
  expect(document.body.textContent).toContain(t('rewind.busy', { chats: 'Coder' }))
})

const kept: KeptReply[] = [
  { reply: 'Edited the readme.', startedAt: new Date().toISOString(), chat: 'Reviewer' },
  { reply: '', startedAt: new Date().toISOString(), chat: null }
]

const files: RestorePreview['files'] = [
  { path: 'a.txt', before: null, after: { type: 'symlink', target: 'x' } }
]

async function openRestore(
  preview: Pick<RestorePreview, 'files' | 'kept'> & Partial<RestorePreview>
): Promise<void> {
  mockMoly({ previewRestore: async () => ({ conflicts: [], chats: [], ...preview }) })
  render(createElement(RewindButtons, { target: target({ restore: 'ready', files: 1 }) }))
  await click(button(document.body, t('rewind.restore')))
}

it('names every reply whose edits stay, with its chat when it is another one', async () => {
  await openRestore({ files, kept })
  const line = document.body.textContent
  expect(line).toContain('Edited the readme.')
  expect(line).toContain('Reviewer')
  expect(line).toContain(t('rewind.noText'))
  expect(button(document.body, plural('rewind.restoreCount', 1)).disabled).toBe(false)
})

it('does not say the files are as before the reply when its edits stay', async () => {
  await openRestore({ files: [], kept })
  expect(document.body.textContent).toContain('Edited the readme.')
  expect(document.body.textContent).not.toContain(t('rewind.nothing'))
})

it('adds no line when every reply was saved', async () => {
  await openRestore({ files, kept: [] })
  expect(document.body.textContent).toContain('a.txt')
  const afterNames = t('rewind.kept', { replies: '\n' }).split('\n')[1]
  expect(document.body.textContent).not.toContain(afterNames)
})

it('names the replies whose edits stay also when files block the restore', async () => {
  await openRestore({ files, kept, conflicts: ['a.txt'] })
  expect(document.body.textContent).toContain(t('rewind.blockedRow'))
  expect(document.body.textContent).toContain('Edited the readme.')
})
