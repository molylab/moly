// @vitest-environment jsdom
import { createElement } from 'react'
import { expect, it } from 'vitest'
import { RewindButtons } from '../../src/renderer/src/components/aui/ReplyRewind'
import type { RewindTarget } from '../../src/renderer/src/components/aui/use-reply-rewind'
import type { ReplyRewind } from '../../src/renderer/src/reply-rewind'
import { t } from '../../src/renderer/src/strings/t'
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
