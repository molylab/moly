// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { act, createElement } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { AgentTurn } from '../../src/shared/checkpoint'
import type { ChatItem } from '../../src/shared/types'
import { threadConverter } from '../../src/renderer/src/chat-thread'
import { liveActivity, liveWork, type LiveWork } from '../../src/renderer/src/live-activity'
import { LiveActivity } from '../../src/renderer/src/components/LiveActivity'
import { ChatView } from '../../src/renderer/src/components/ChatView'
import { apply, useMoly } from '../../src/renderer/src/store'
import { defaultState } from '../../src/main/store'
import { sessionOf, taskOf } from '../fixtures/session'
import { t } from '../../src/renderer/src/strings/t'
import {
  button,
  click,
  render,
  reportIntersection,
  stubResizeObserver,
  mockMoly
} from '../fixtures/dom'

const start = '2026-11-14T12:00:00.000Z'
const session = sessionOf('s', { taskId: 'task', status: 'running' })
const user: ChatItem = { kind: 'user', id: 'u', turnId: 'turn', content: [] }
const tool: ChatItem = {
  kind: 'tool',
  id: 'tool',
  turnId: 'turn',
  title: 'Compute wave levels',
  status: 'in_progress',
  toolName: null,
  content: [],
  startedAt: start
}
const thought: ChatItem = {
  kind: 'thought',
  id: 'thought',
  turnId: 'turn',
  content: [{ type: 'text', text: 'First idea. Latest sentence.' }]
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(start)
  stubResizeObserver()
  mockMoly({
    getOptions: vi.fn().mockResolvedValue([]),
    getSessionIdentity: vi.fn().mockResolvedValue(null)
  })
  useMoly.setState(useMoly.getInitialState(), true)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('pauses streaming messages offscreen and unobserves when streaming ends or chat unmounts', () => {
  const unobserve = vi.spyOn(IntersectionObserver.prototype, 'unobserve')
  const state = defaultState()
  state.tasks = [taskOf('task')]
  state.sessions = [session]
  useMoly.setState({
    chats: {
      s: [
        user,
        {
          kind: 'agent',
          id: 'reply',
          turnId: 'turn',
          content: [{ type: 'text', text: 'A response in progress' }]
        }
      ]
    }
  })
  const view = render(createElement(ChatView, { state, sessionId: 's' }))
  const message = view.container.querySelector('.streaming')
  if (!message) throw new Error('Missing streaming message')
  expect(message.hasAttribute('data-offscreen')).toBe(true)
  reportIntersection(message, true)
  expect(message.hasAttribute('data-offscreen')).toBe(false)
  reportIntersection(message, false)
  expect(message.hasAttribute('data-offscreen')).toBe(true)
  view.rerender(
    createElement(ChatView, {
      state: { ...state, sessions: [{ ...session, status: 'idle' }] },
      sessionId: 's'
    })
  )
  expect(unobserve).toHaveBeenCalledWith(message)
  expect(message.hasAttribute('data-offscreen')).toBe(false)
  view.rerender(createElement(ChatView, { state, sessionId: 's' }))
  expect(message.hasAttribute('data-offscreen')).toBe(true)
  unobserve.mockClear()
  view.unmount()
  expect(unobserve).toHaveBeenCalledWith(message)
})

it('names thinking, active tools, reply streaming, compacting and switching', () => {
  expect(liveActivity(session, [user], false)?.label).toBe('Claude is thinking…')
  expect(liveActivity({ ...session, agent: 'codex' }, [user], false)?.label).toBe(
    'Codex is thinking…'
  )
  expect(liveActivity(session, [user, tool], false)?.label).toBe('Running: Compute wave levels')
  expect(
    liveActivity(session, [user, { kind: 'agent', id: 'a', turnId: 'turn', content: [] }], false)
      ?.label
  ).toBe('Writing a reply…')
  expect(liveActivity(session, [{ ...user, origin: 'compact' }], false)?.label).toBe('Compacting…')
  expect(liveActivity(session, [user, tool], false, { switchingAccount: 'Work' })?.label).toBe(
    'Switching to Work…'
  )
})

it('returns to thinking after a tool finishes, without reviving previous thoughts or turns', () => {
  expect(
    liveActivity(session, [user, thought, { ...tool, status: 'completed' }], false)?.label
  ).toBe('Claude is thinking…')
  expect(
    liveActivity(
      session,
      [thought, { kind: 'turn-end', id: 'e', turnId: 'turn', stopReason: 'end_turn' }],
      false
    )
  ).toMatchObject({ label: 'Claude is thinking…' })
})

it('hides the line at end, stop, and permission, including switching', () => {
  for (const status of ['idle', 'stopped', 'error', 'queued'] as const)
    expect(liveActivity({ ...session, status }, [tool], false)).toBeNull()
  expect(liveActivity(session, [tool], true)).toBeNull()
  expect(liveActivity(session, [tool], true, { switchingAccount: 'Work' })).toBeNull()
})

const since = '2026-11-14T11:59:46.000Z'

it('ranks a provider retry above compacting, tools and thoughts, below switching and starting', () => {
  const retry = { kind: 'rate_limited', attempt: 2, maxAttempts: 10, since } as const
  expect(liveActivity(session, [user, thought, tool], false, { retry })).toMatchObject({
    label: 'Rate limited · retrying',
    startedAt: since,
    retry: { count: '(2/10)', title: 'Rate limited · retrying (2/10)' }
  })
  expect(liveActivity(session, [{ ...user, origin: 'compact' }], false, { retry })?.label).toBe(
    'Rate limited · retrying'
  )
  expect(liveActivity(session, [user], false, { retry, switchingAccount: 'Work' })?.label).toBe(
    'Switching to Work…'
  )
  expect(liveActivity(session, [user], false, { retry, startingSince: since })?.label).toBe(
    'Reconnecting…'
  )
  expect(liveActivity(session, [user, tool], true, { retry })).toBeNull()
  expect(liveActivity(session, [user, tool], false, {})?.label).toBe('Running: Compute wave levels')
})

it('words each retry kind, with or without an attempt count', () => {
  expect(liveActivity(session, [user], false, { retry: { kind: 'busy', since } })).toMatchObject({
    label: 'Server busy · retrying',
    retry: { count: undefined, title: 'Server busy · retrying' }
  })
  expect(
    liveActivity({ ...session, agent: 'codex' }, [user], false, {
      retry: { kind: 'reconnecting', attempt: 3, maxAttempts: 5, since }
    })
  ).toMatchObject({ label: 'Connection to Codex lost · retrying', retry: { count: '(3/5)' } })
})

it('shows the warning triangle, the count outside the truncated label and the time waited since the first retry', () => {
  const activity = liveActivity(session, [user], false, {
    retry: { kind: 'rate_limited', attempt: 2, maxAttempts: 10, since }
  })
  const view = render(createElement(LiveActivity, { activity, startedAt: since }))
  const line = view.container.querySelector('[data-live-activity]')
  expect(line?.querySelector('.glyph-spin')).toBeNull()
  expect(line?.querySelector('svg')?.getAttribute('aria-label')).toBe('Warning')
  expect(line?.querySelector('.truncate')?.textContent).toBe('Rate limited · retrying')
  expect(line?.textContent).toBe('Rate limited · retrying(2/10)waited 14s')
  expect(line?.querySelector('[role="status"]')?.getAttribute('title')).toBe(
    'Rate limited · retrying (2/10)'
  )
  act(() => vi.advanceTimersByTime(65000))
  expect(line?.textContent).toContain('waited 1m 19s')
  view.rerender(
    createElement(LiveActivity, {
      activity: liveActivity(session, [user], false),
      startedAt: start
    })
  )
  expect(view.container.textContent).toContain('Claude is thinking…')
  expect(view.container.textContent).not.toContain('waited')
  view.rerender(createElement(LiveActivity, { activity: null, startedAt: start }))
  expect(vi.getTimerCount()).toBe(0)
  view.unmount()
})

it('shows an animated mark and elapsed turn time, preserves it across activity changes and cleans its timer', () => {
  const activity = liveActivity(session, [user], false)
  const view = render(createElement(LiveActivity, { activity, startedAt: start }))
  expect(view.container.querySelector('.glyph-spin')).not.toBeNull()
  act(() => vi.advanceTimersByTime(65000))
  expect(view.container.textContent).toContain('1m 05s')
  view.rerender(
    createElement(LiveActivity, {
      activity: liveActivity(session, [tool], false),
      startedAt: start
    })
  )
  expect(view.container.textContent).toContain('1m 05s')
  view.rerender(createElement(LiveActivity, { activity: null, startedAt: start }))
  expect(view.container.textContent).toBe('')
  expect(vi.getTimerCount()).toBe(0)
  view.unmount()
})

const reply = (id: string, text: string): ChatItem => ({
  kind: 'agent',
  id,
  turnId: 'turn',
  content: [{ type: 'text', text }]
})
const done: ChatItem = {
  ...tool,
  status: 'completed',
  completedAt: '2026-11-14T12:00:49.000Z',
  output: 'levels ready'
}
const failed: ChatItem = { ...done, id: 'failed', title: 'npm test', status: 'failed' }

function openChat(
  items: ChatItem[],
  turns: AgentTurn[] = []
): {
  container: HTMLElement
  line: () => Element | null
  show: (items: ChatItem[]) => Promise<void>
  finish: () => void
} {
  const state = defaultState()
  state.tasks = [taskOf('task')]
  state.sessions = [session]
  state.agentTurns = turns
  useMoly.setState({ state, chats: { s: items }, liveActivities: { s: { turnStartedAt: start } } })
  const view = render(createElement(ChatView, { state, sessionId: 's' }))
  return {
    container: view.container,
    line: () => view.container.querySelector('[data-live-activity]'),
    show: (next) => act(async () => useMoly.setState({ chats: { s: next } })),
    finish: () => {
      const idle = { ...state, sessions: [{ ...session, status: 'idle' as const }] }
      act(() => useMoly.setState({ state: idle }))
      view.rerender(createElement(ChatView, { state: idle, sessionId: 's' }))
    }
  }
}

const expanded = (root: Element | null): (string | null | undefined)[] =>
  [...(root?.querySelectorAll('[aria-expanded="true"]') ?? [])].map((toggle) => toggle.textContent)

it('folds the work since the last text into the one line at the chat bottom', async () => {
  const chat = openChat([user])
  expect(chat.line()?.parentElement?.lastElementChild).toBe(chat.line())
  expect(chat.line()?.textContent).toBe('ClaudeClaude is thinking…0s')
  expect(chat.line()?.querySelector('button')).toBeNull()

  await chat.show([user, thought])
  expect(chat.container.textContent?.match(/Latest sentence\./g)).toHaveLength(1)
  expect(chat.line()?.textContent).toBe('Latest sentence.0s')
  await click(button(chat.container, 'Latest sentence.0s'))
  expect(chat.line()?.textContent).toContain('First idea. Latest sentence.')

  await chat.show([user, thought, done])
  expect(chat.container.querySelectorAll('.glyph-spin')).toHaveLength(1)
  expect(chat.line()?.textContent).toMatch(
    /^Claude is thinking…· 1 step0sFirst idea\. Latest sentence\..*levels ready/
  )
  expect([...chat.container.querySelectorAll('.who')].map((who) => who.textContent)).toEqual([
    'You',
    'Claude'
  ])
  await click(button(chat.container, 'Claude is thinking…· 1 step0s'))
  expect(chat.container.textContent).not.toContain('First idea.')
})

it('keeps an opened list and its opened step through the text that follows and the end', async () => {
  const work = [user, thought, done]
  const chat = openChat(work)
  await click(button(chat.container, 'Claude is thinking…· 1 step0s'))
  await click(button(chat.container, 'Compute wave levelslevels ready49s'))
  await chat.show([...work, reply('a', 'Found it.')])
  expect(chat.line()?.textContent).toBe('Writing a reply…0s')
  expect(expanded(chat.container)).toEqual(['1 step · 49s', 'Compute wave levelslevels ready49s'])

  await chat.show([...work, reply('a', 'Found it.'), { ...done, id: 'next' }])
  expect(chat.line()?.textContent).toBe('Claude is thinking…· 1 step0s')
  expect(expanded(chat.line())).toEqual([])
  chat.finish()
  expect(chat.line()).toBeNull()
  expect(expanded(chat.container)).toHaveLength(2)
})

it('keeps the list open when its first step fails and moves to a row of its own', async () => {
  const chat = openChat([user, tool, { ...tool, id: 'second', title: 'Second' }])
  await click(button(chat.container, 'Running: Second· 2 steps0s'))
  await chat.show([user, { ...failed, id: tool.id }, { ...tool, id: 'second', title: 'Second' }])
  expect(expanded(chat.line())).toEqual(['Running: Second· 1 step0s'])
  expect(chat.line()?.textContent).not.toContain('npm test')
  expect(chat.container.textContent).toContain('npm test')
})

it('keeps every parallel call in the one open list when one between them fails', async () => {
  const third: ChatItem = { ...tool, id: 'third', title: 'Third' }
  const chat = openChat([user, tool, { ...tool, id: failed.id }, third])
  await click(button(chat.container, 'Running: Third· 3 steps0s'))
  await chat.show([user, tool, failed, third])
  expect(expanded(chat.container)).toEqual(['Running: Third· 2 steps0s'])
  expect(chat.line()?.textContent).toMatch(/Compute wave levels.*Third/)
  expect(chat.line()?.textContent).not.toContain('npm test')
  await chat.show([user, done, failed, third])
  expect(expanded(chat.container)).toEqual(['1 step · 49s', 'Running: Third· 1 step0s'])
})

it('keeps the opened list outside the announced line and still while the clock ticks', async () => {
  const chat = openChat([user, done])
  await click(button(chat.container, 'Claude is thinking…· 1 step0s'))
  const status = chat.line()?.querySelector('[role="status"]')
  expect(status?.textContent).not.toContain('levels ready')
  const changed: Node[] = []
  const observer = new MutationObserver((records) =>
    changed.push(...records.map(({ target }) => target))
  )
  observer.observe(chat.container, { subtree: true, childList: true, characterData: true })
  await act(async () => vi.advanceTimersByTime(1000))
  observer.disconnect()
  expect(changed).toHaveLength(1)
  expect(status?.contains(changed[0])).toBe(true)
})

it('keeps the work before a steering message above it, with the name once over each part', async () => {
  const steer: ChatItem = {
    ...user,
    id: 'steer',
    content: [{ type: 'text', text: 'Check the docs too' }]
  }
  const chat = openChat([user, done])
  await click(button(chat.container, 'Claude is thinking…· 1 step0s'))
  await chat.show([user, done, steer])
  expect(expanded(chat.container)).toEqual(['1 step · 49s'])
  expect(chat.line()?.textContent).toBe('ClaudeClaude is thinking…0s')
  await chat.show([user, done, steer, { ...done, id: 'next' }])
  expect(expanded(chat.container)).toEqual(['1 step · 49s'])
  expect(chat.line()?.textContent).toBe('Claude is thinking…· 1 step0s')
})

it('keeps the step counter beside the retry state', () => {
  const chat = openChat([user, done])
  act(() =>
    useMoly.setState({
      liveActivities: {
        s: { retry: { kind: 'rate_limited', attempt: 2, maxAttempts: 10, since: start } }
      }
    })
  )
  expect(chat.line()?.querySelector('svg')?.getAttribute('aria-label')).toBe('Warning')
  expect(chat.line()?.textContent).toBe('Rate limited · retrying(2/10)· 1 stepwaited 0s')
})

it('leaves the media of a live step in the message', async () => {
  const loadMedia = vi.fn().mockResolvedValue({ src: 'moly-media://clip.mp4' })
  mockMoly({
    getOptions: vi.fn().mockResolvedValue([]),
    getSessionIdentity: vi.fn().mockResolvedValue(null),
    loadMedia
  })
  const made: ChatItem = {
    ...done,
    media: [{ kind: 'video', url: 'https://cdn.higgsfield.ai/clip.mp4' }]
  }
  const chat = openChat([user, made])
  await act(async () => {})
  const video = chat.container.querySelector('video')
  expect(video).not.toBeNull()
  expect(chat.line()?.contains(video)).toBe(false)
  expect(chat.line()?.textContent).toContain('· 1 step')
  await chat.show([user, made, reply('a', 'Here it is.')])
  expect(chat.container.querySelector('video')).toBe(video)
  expect(loadMedia).toHaveBeenCalledTimes(1)
})

it('takes only the work the running reply ends with', () => {
  const work = (items: ChatItem[], over: Partial<typeof session> = {}): LiveWork | undefined =>
    liveWork({ ...session, ...over }, items, threadConverter()(items))
  const ids = (items: ChatItem[]): string[] | undefined => work(items)?.steps?.map(({ id }) => id)
  const end: ChatItem = { kind: 'turn-end', id: 'end', turnId: 'turn', stopReason: 'end_turn' }
  const notice: ChatItem = { kind: 'notice', id: 'n', turnId: null, text: 'Task stopped' }

  expect(ids([user, reply('a', 'Text'), thought, done])).toEqual(['thought', 'tool'])
  expect(ids([user, done, reply('a', 'Text')])).toBeUndefined()
  expect(ids([user, done, failed])).toBeUndefined()
  expect(ids([user, done, notice])).toEqual(['tool'])
  expect(ids([user, tool, failed])).toEqual(['tool'])
  const third = { ...tool, id: 'third' }
  expect(ids([user, tool, failed, third])).toEqual(['tool', 'third'])
  expect(ids([user, tool, failed, { ...done, id: 'third' }])).toEqual(['tool', 'third'])
  expect(ids([user, done, failed, third])).toEqual(['third'])
  expect(ids([user, tool, failed, reply('a', 'Text')])).toBeUndefined()
  expect(work([user, done, { ...user, id: 'steer' }])).toEqual({ unnamed: true })
  expect(work([user, done, end])).toEqual({ unnamed: false, steps: undefined })
  expect(work([user, done, end, { ...user, id: 'u2', turnId: 'next' }])).toEqual({ unnamed: true })
  expect(work([user, done], { status: 'idle' })).toBeUndefined()
  expect(work([])).toEqual({ unnamed: true })
  expect(work([{ ...user, origin: 'compact' }, done])).toBeUndefined()
})

it('keeps the reply once and hides the live line behind a permission request', () => {
  const state = defaultState()
  state.tasks = [taskOf('task')]
  state.sessions = [session]
  useMoly.setState({
    chats: {
      s: [
        user,
        {
          kind: 'agent',
          id: 'a',
          turnId: 'turn',
          content: [{ type: 'text', text: 'The answer streams here.' }]
        },
        done
      ]
    }
  })
  const view = render(createElement(ChatView, { state, sessionId: 's' }))
  expect(view.container.textContent?.match(/The answer streams here\./g)).toHaveLength(1)
  expect(view.container.querySelector('[data-live-activity]')?.textContent).toContain('· 1 step')
  act(() =>
    useMoly.setState({
      requests: [
        {
          type: 'permission-request',
          askedAt: '2026-01-01T00:00:00.000Z',
          sessionId: 's',
          acpSessionId: 'acp',
          requestId: 'p',
          toolKind: null,
          title: 'pwd',
          toolCall: { toolCallId: 'permission', title: 'pwd', kind: 'execute' },
          options: [{ optionId: 'allow', name: 'Allow', kind: 'allow_once' }]
        }
      ]
    })
  )
  expect(view.container.querySelector('[data-live-activity]')).toBeNull()
  expect(view.container.textContent).toContain('wants to run a command')
  expect(button(view.container, '1 step · 49s')).toBeDefined()
})

it('uses the original turn start when reopening the chat and resets for a new turn', () => {
  vi.setSystemTime('2026-11-14T12:02:00.000Z')
  const activity = liveActivity(session, [user], false)
  const view = render(createElement(LiveActivity, { activity, startedAt: start }))
  expect(view.container.textContent).toContain('2m 00s')
  const line = view.container.firstElementChild
  view.rerender(createElement(LiveActivity, { activity, startedAt: '2026-11-14T12:02:00.000Z' }))
  expect(view.container.textContent).toContain('0s')
  expect(view.container.firstElementChild).toBe(line)
})

it('suppresses activity for removing and superseded sessions', () => {
  expect(liveActivity({ ...session, removing: true }, [tool], false)).toBeNull()
  expect(liveActivity({ ...session, supersededBy: 'next' }, [tool], false)).toBeNull()
})
it('refreshes the clock immediately on activation and announces thoughts', () => {
  const view = render(createElement(LiveActivity, { activity: null, startedAt: start }))
  act(() => vi.advanceTimersByTime(65000))
  view.rerender(
    createElement(LiveActivity, {
      activity: liveActivity(session, [thought], false),
      startedAt: start
    })
  )
  expect(view.container.querySelector('[role="status"]')?.textContent).toContain('Latest sentence.')
  expect(view.container.textContent).toContain('1m 05s')
})
it('shows only the live compact progress label', () => {
  const state = defaultState()
  state.tasks = [taskOf('task')]
  state.sessions = [session]
  useMoly.setState({ chats: { s: [{ ...user, origin: 'compact', process: 'handover' }] } })
  const view = render(createElement(ChatView, { state, sessionId: 's' }))
  expect(view.container.textContent).toContain('Compacting…')
  expect(view.container.textContent).not.toContain('writing the handover')
})

it('shows startup in the live line', () => {
  expect(liveActivity(session, [], false, { startingSince: start })?.label).toBe(
    'Claude is starting…'
  )
})

it('an existing session reconnects, even before its chat is on screen; a new one is starting', () => {
  const existing = { ...session, acpSessionId: 'acp' }
  expect(liveActivity(existing, [], false, { startingSince: start })?.label).toBe('Reconnecting…')
  expect(liveActivity(session, [], false, { startingSince: start })?.label).toBe(
    'Claude is starting…'
  )
})

it('the start timer counts from this start, not from the last turn', () => {
  const state = defaultState()
  state.tasks = [taskOf('task')]
  state.sessions = [
    { ...session, status: 'idle', acpSessionId: 'acp', lastActiveAt: '2026-11-14T11:37:43.000Z' }
  ]
  useMoly.setState({ liveActivities: { s: { startingSince: start } } })
  const view = render(createElement(ChatView, { state, sessionId: 's' }))
  act(() => vi.advanceTimersByTime(3000))
  const line = view.container.querySelector('[data-live-activity]')?.textContent
  expect(line).toContain('Reconnecting…3s')
  expect(line).not.toContain('22m')
})

it('segments only changed thought text', () => {
  const segment = vi.spyOn(Intl.Segmenter.prototype, 'segment')
  const next: ChatItem = {
    ...thought,
    content: [{ type: 'text', text: 'A new idea. Check the result.' }]
  }
  liveActivity(session, [next], false)
  liveActivity(session, [next], false)
  expect(segment).toHaveBeenCalledTimes(1)
  segment.mockRestore()
})

it('resets switching elapsed time without replacing the live line', () => {
  const state = defaultState()
  state.tasks = [taskOf('task')]
  state.sessions = [session]
  useMoly.setState({ liveActivities: { s: { turnStartedAt: start } } })
  const view = render(createElement(ChatView, { state, sessionId: 's' }))
  const line = view.container.querySelector('[data-live-activity]')
  act(() => vi.advanceTimersByTime(65000))
  expect(line?.textContent).toContain('1m 05s')
  act(() =>
    useMoly.setState({
      liveActivities: { s: { switchingAccount: 'Work', turnStartedAt: new Date().toISOString() } }
    })
  )
  expect(view.container.querySelector('[data-live-activity]')).toBe(line)
  expect(line?.textContent).toContain('Switching to Work…0s')
})

it('shows quiet reconnecting above an enabled composer with the saved chat visible', () => {
  const state = defaultState()
  state.tasks = [taskOf('task')]
  state.sessions = [{ ...session, status: 'idle' }]
  useMoly.setState({
    chats: { s: [{ ...user, content: [{ type: 'text', text: 'Saved message' }] }] },
    liveActivities: { s: { startingSince: start } }
  })
  const view = render(createElement(ChatView, { state, sessionId: 's' }))
  expect(view.container.textContent).toContain('Saved message')
  expect(view.container.querySelector('[role="status"]')?.textContent).toContain('Reconnecting…')
  expect(view.container.querySelector('[data-live-activity]')).not.toBeNull()
  const composer = view.container.querySelector('textarea')
  expect(composer).not.toBeNull()
  expect(composer?.disabled).toBe(false)
  expect(liveActivity(session, [user], false, { startingSince: start })?.label).toBe(
    'Reconnecting…'
  )
})

it('a compacted successor with an empty chat reconnects quietly, and a failed start replaces the line with its error', () => {
  mockMoly({
    getOptions: vi.fn().mockResolvedValue([]),
    getSessionIdentity: vi.fn().mockResolvedValue(null),
    readHandover: vi.fn().mockResolvedValue('Handover notes')
  })
  const state = defaultState()
  state.tasks = [taskOf('task')]
  const successor = {
    ...session,
    status: 'idle' as const,
    acpSessionId: 'acp',
    handoverFile: '/tmp/handover.md'
  }
  state.sessions = [successor]
  apply({ type: 'session-activity', sessionId: 's', activity: { startingSince: start } })
  const view = render(createElement(ChatView, { state, sessionId: 's' }))
  expect(view.container.textContent).toContain('Worktree handover')
  expect(view.container.querySelector('[data-live-activity]')?.textContent).toContain(
    'Reconnecting…'
  )
  expect(view.container.textContent).not.toContain('Claude is starting…')

  act(() => {
    apply({ type: 'session-activity', sessionId: 's', activity: {} })
    apply({
      type: 'session-status',
      sessionId: 's',
      status: 'error',
      error: 'The agent exited with code 1'
    })
  })
  const failed = { ...state, sessions: [{ ...successor, status: 'error' as const }] }
  view.rerender(createElement(ChatView, { state: failed, sessionId: 's' }))
  expect(view.container.querySelector('[data-live-activity]')).toBeNull()
  expect(view.container.textContent).toContain('Session stopped')
  expect(view.container.textContent).toContain('The agent exited with code 1')
})

it('shows switching before reconnecting when both are active', () => {
  const state = defaultState()
  state.tasks = [taskOf('task')]
  state.sessions = [{ ...session, status: 'idle' }]
  useMoly.setState({
    chats: { s: [user] },
    liveActivities: { s: { startingSince: start, switchingAccount: 'Work' } }
  })
  const view = render(createElement(ChatView, { state, sessionId: 's' }))
  expect(view.container.querySelector('[data-live-activity]')?.textContent).toContain(
    'Switching to Work…'
  )
  expect(view.container.textContent).not.toContain('Reconnecting…')
})

it('pulses the label while working and stops when the list is open or the reply ends', async () => {
  const chat = openChat([user, tool])
  expect(chat.container.querySelector('.live-activity-text')?.textContent).toBe(
    'Running: Compute wave levels'
  )
  await click(button(chat.container, 'Running: Compute wave levels· 1 step0s'))
  expect(chat.container.querySelector('.live-activity-text')).toBeNull()
  expect(chat.container.querySelector('.truncate')?.textContent).toBe(
    'Running: Compute wave levels'
  )
  chat.finish()
  expect(chat.container.querySelector('.live-activity-text')).toBeNull()
})

it('uses theme text with an opacity-only pulse and stops animations for reduced motion', () => {
  const css = readFileSync('src/renderer/src/main.css', 'utf8')
  const text = css.match(/\.live-activity-text\s*{([^}]+)}/)?.[1]
  expect(text).toContain('color: var(--fg-2)')
  expect(text).toContain('animation: activity-pulse 2s ease-in-out infinite')
  expect(text).not.toMatch(/background|transparent/)
  expect(css).not.toContain('activity-sheen')
  const pulse = css.match(/@keyframes activity-pulse\s*{([\s\S]*?)(?=\n})/)?.[1]
  expect(pulse).toBeDefined()
  expect(pulse?.match(/[\w-]+\s*:[^;]+;/g)).toEqual(['opacity: 1;', 'opacity: 0.55;'])
  expect(css.match(/\.agent-logo\s*{([^}]+)}/)?.[1]).toContain('background: currentColor')
  expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)[\s\S]*?animation: none !important/)
})

it('names a long wait using current session names without a Running prefix', () => {
  const waiting = { ...tool, toolName: 'mcp__molylab__wait_for_session', input: { id: 'target' } }
  const names = {
    sessions: [{ id: 'target', taskId: 'task', name: 'Orchestrator' }],
    tasks: [{ id: 'task', title: 'molylab' }]
  }
  expect(liveActivity(session, [user, waiting], false, {}, names)).toMatchObject({
    label: 'Waiting for Orchestrator · molylab',
    startedAt: start
  })
  names.sessions[0].name = 'Renamed'
  expect(liveActivity(session, [user, waiting], false, {}, names)?.label).toBe(
    'Waiting for Renamed · molylab'
  )
})

it('falls back to the thinking label while a thought has no headline yet', () => {
  const item: ChatItem = { ...thought, content: [{ type: 'text', text: '**Reading the uplo' }] }
  expect(liveActivity(session, [item], false)?.label).toBe('Claude is thinking…')
})

it('shows two status lines and one spinner under a running reply with three background tasks', () => {
  const earlier: AgentTurn = {
    id: 'one',
    taskId: 'task',
    sessionId: 's',
    frontend: false,
    startedAt: start,
    endedAt: start,
    before: 'before',
    after: 'after',
    files: [],
    tooMany: null,
    notCovered: [],
    overlap: [],
    alongside: [],
    reply: 'Earlier reply',
    stopReason: 'end_turn',
    error: null,
    revertedAt: null,
    revertedTo: null,
    restore: null
  }
  useMoly.setState({
    background: {
      s: ['build', 'dev', 'second'].map((id) => ({
        id,
        kind: 'task' as const,
        name: id,
        taskType: 'shell',
        state: 'running',
        canStop: true,
        startedAt: start,
        usage: null,
        context: null
      }))
    }
  })
  const { container } = openChat(
    [
      { ...user, id: 'u1', turnId: 'one' },
      { ...reply('a1', 'Earlier reply'), turnId: 'one' },
      { kind: 'turn-end', id: 'end', turnId: 'one', stopReason: 'end_turn' },
      user,
      thought,
      ...['read', 'search', 'run'].map((id) => ({ ...done, id }))
    ],
    [earlier]
  )

  const transcript = container.querySelector(`[aria-label="${t('chat.transcript')}"]`)
  expect(transcript?.textContent).toBe(
    'YouClaudeEarlier replyCopyFork from hereYouClaudeClaude is thinking…· 3 steps0s'
  )
  const [strip, field, ...rest] = container.querySelector('.chat-foot')?.children ?? []
  expect(strip?.textContent).toBe('3 tasks running')
  expect(field?.querySelector('textarea, [role="textbox"]')).not.toBeNull()
  expect(rest).toEqual([])
  expect(container.querySelectorAll('.glyph-spin, .animate-spin')).toHaveLength(1)
})

const focused = (): string | null =>
  document.activeElement instanceof HTMLButtonElement ? document.activeElement.textContent : null
const settle = (): Promise<void> => act(async () => void vi.advanceTimersByTime(0))
const focus = async (element: HTMLElement): Promise<void> => {
  element.focus()
  await click(element)
}
const shot: ChatItem = {
  ...done,
  content: [{ type: 'content', content: { type: 'image', mimeType: 'image/png', data: 'AA==' } }]
}

it('hands the focus on the line to the fold, so Enter answers nothing', async () => {
  const sendQuickReply = vi.fn()
  mockMoly({
    getOptions: vi.fn().mockResolvedValue([]),
    getSessionIdentity: vi.fn().mockResolvedValue(null),
    sendQuickReply
  })
  const chat = openChat([user, done])
  await focus(button(chat.container, 'Claude is thinking…· 1 step0s'))
  act(() =>
    useMoly.setState({
      quickReplies: {
        s: {
          id: 'q',
          kind: 'generated',
          loading: false,
          question: 'File it?',
          replies: [
            { text: 'Yes', recommended: false },
            { text: 'No', recommended: false }
          ]
        }
      }
    })
  )
  await chat.show([user, done, reply('a', 'File it?')])
  await settle()
  expect(focused()).toBe('1 step · 49s')
  act(() => {
    document.activeElement?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })
    )
  })
  expect(sendQuickReply).not.toHaveBeenCalled()
})

it("keeps the focus on a step's row and picture when they move, both ways", async () => {
  const chat = openChat([user, shot])
  await click(button(chat.container, 'Claude is thinking…· 1 step0s'))
  button(chat.container, 'Compute wave levelslevels ready49s').focus()
  await chat.show([user, shot, reply('a', 'Found it.')])
  await settle()
  expect(chat.line()?.contains(document.activeElement)).toBe(false)
  expect(focused()).toBe('Compute wave levelslevels ready49s')

  await chat.show([user, shot])
  await settle()
  expect(chat.line()?.contains(document.activeElement)).toBe(true)
  expect(focused()).toBe('Compute wave levelslevels ready49s')

  button(chat.container, t('chat.openImage')).focus()
  await chat.show([user, shot, reply('a', 'Found it.')])
  await settle()
  expect(document.activeElement).toBe(button(chat.container, t('chat.openImage')))
})

it('follows a focused step that fails to its own row', async () => {
  const chat = openChat([user, tool, { ...tool, id: 'second', title: 'Second' }])
  await click(button(chat.container, 'Running: Second· 2 steps0s'))
  button(chat.container, 'Compute wave levelsnow').focus()
  await chat.show([user, { ...failed, id: tool.id }, { ...tool, id: 'second', title: 'Second' }])
  await settle()
  expect(focused()).toContain('npm test')
})

it('follows a step that joins a failed row, or whose only fold turns into that row', async () => {
  const chat = openChat([user, tool])
  await focus(button(chat.container, 'Running: Compute wave levels· 1 step0s'))
  await chat.show([user, { ...failed, id: tool.id }])
  await settle()
  expect(focused()).toContain('npm test')

  await chat.show([user, failed, { ...tool, id: 'again', title: 'npm test' }])
  await focus(button(chat.container, 'Running: npm test· 1 step0s'))
  await chat.show([user, failed, { ...failed, id: 'again' }])
  await settle()
  expect(focused()).toContain('×2')
})

it('follows the opened steps when the line moves on, unless the person went elsewhere', async () => {
  const next = { ...tool, id: 'next' }
  const chat = openChat([user, done])
  await focus(button(chat.container, 'Claude is thinking…· 1 step0s'))
  await chat.show([user, done, reply('a', 'Found it.'), next])
  await settle()
  expect(focused()).toBe('1 step · 49s')

  await focus(button(chat.container, 'Running: Compute wave levels· 1 step0s'))
  await chat.show([user, done, reply('a', 'Found it.'), next, reply('b', 'And more.')])
  await settle()
  expect(focused()).toBe('1 step')

  const third = [user, done, reply('a', 'Found it.'), { ...next, id: 'third' }]
  await chat.show(third)
  await focus(button(chat.container, 'Running: Compute wave levels· 1 step0s'))
  await chat.show([...third, reply('c', 'Still more.'), { ...next, id: 'fourth' }])
  const field = chat.container.querySelector<HTMLElement>('textarea, [role="textbox"]')
  field?.focus()
  await settle()
  expect(document.activeElement).toBe(field)
})

it('stays on a line that still shows some of its steps', async () => {
  const third: ChatItem = { ...tool, id: 'third', title: 'Third' }
  const chat = openChat([user, tool, { ...tool, id: failed.id }, third])
  await focus(button(chat.container, 'Running: Third· 3 steps0s'))
  await chat.show([user, done, failed, third])
  await settle()
  expect(document.activeElement).toBe(button(chat.container, 'Running: Third· 1 step0s'))
})

it('keeps a step that fails opened, with its picture enlarged', async () => {
  const running: ChatItem = { ...shot, status: 'in_progress', completedAt: undefined }
  const chat = openChat([user, running])
  await click(button(chat.container, 'Running: Compute wave levels· 1 step0s'))
  await focus(button(chat.container, 'Compute wave levelslevels readynow'))
  await chat.show([user, { ...running, status: 'failed' }])
  await settle()
  expect(expanded(chat.container)).toContain(focused())

  await chat.show([user, running])
  await settle()
  await focus(button(chat.container, t('chat.openImage')))
  await chat.show([user, { ...running, status: 'failed' }])
  await settle()
  expect(chat.container.querySelector('dialog')?.open).toBe(true)
  expect(document.activeElement).toBe(button(chat.container, t('chat.openImage')))
})

it('keeps a picture enlarged while a retry joins its failed row', async () => {
  const first: ChatItem = { ...shot, id: 'first', title: 'npm test', status: 'failed' }
  const chat = openChat([user, first])
  await focus(button(chat.container, t('chat.openImage')))
  await chat.show([user, first, { ...first, id: 'again' }])
  await settle()
  expect(chat.container.textContent).toContain('×2')
  expect(chat.container.querySelector('dialog')?.open).toBe(true)
  expect(document.activeElement).toBe(button(chat.container, t('chat.openImage')))
})

it('keeps an enlarged picture open through the move, until the person closes it', async () => {
  const chat = openChat([user, shot])
  await click(button(chat.container, 'Claude is thinking…· 1 step0s'))
  await focus(button(chat.container, t('chat.openImage')))
  await chat.show([user, shot, reply('a', 'Found it.')])
  await settle()
  const dialog = chat.container.querySelector('dialog')
  expect(dialog?.open).toBe(true)
  expect(dialog?.className).toContain('animate-none')
  expect(document.activeElement).toBe(button(chat.container, t('chat.openImage')))
  act(() => dialog?.close())
  expect(chat.container.querySelector('dialog')).toBeNull()
  await click(button(chat.container, t('chat.openImage')))
  expect(chat.container.querySelector('dialog')?.className).not.toContain('animate-none')
})
