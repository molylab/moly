// @vitest-environment jsdom
import { createElement } from 'react'
import { defaultState } from '../../src/main/store'
import type { SpawnedHelper } from '../../src/renderer/src/background-count'
import { Board } from '../../src/renderer/src/components/Board'
import { Sidebar } from '../../src/renderer/src/components/Sidebar'
import { act } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { resultKey } from '../../src/renderer/src/needs-you'
import { toggleBackground, useMoly } from '../../src/renderer/src/store'
import { en } from '../../src/renderer/src/strings/en'
import { BackgroundStrip } from '../../src/renderer/src/components/BackgroundStrip'
import type { BackgroundItem } from '../../src/shared/types'
import {
  button,
  click,
  get,
  mockMoly,
  render,
  stubResizeObserver,
  stubScrollIntoView
} from '../fixtures/dom'
import { sessionOf, taskOf } from '../fixtures/session'

it('shows live tasks and disappears when main drops the last one', async () => {
  const task: BackgroundItem = {
    id: 'task',
    kind: 'task',
    taskType: 'shell',
    name: 'Server',
    state: 'running',
    canStop: true,
    startedAt: null,
    usage: null,
    context: null
  }
  const props = { sessionId: 'parent', requests: [], helpers: [] }
  const { container, rerender } = render(
    createElement(BackgroundStrip, {
      ...props,
      items: [task]
    })
  )
  expect(container.textContent).toBe('1 task running')
  await click(get(container, 'button'))
  expect(container.textContent).toContain('Server')
  rerender(createElement(BackgroundStrip, { ...props, items: [] }))
  expect(container.innerHTML).toBe('')
})

it('a task row shows its progress on a second line, cut to one line with the full text on hover', async () => {
  const task: BackgroundItem = {
    id: 'task',
    kind: 'task',
    taskType: 'workflow',
    name: 'build-ticket',
    state: 'running',
    canStop: true,
    startedAt: null,
    usage: null,
    context: null
  }
  const props = { sessionId: 'parent', requests: [], helpers: [] }
  const { container, rerender } = render(
    createElement(BackgroundStrip, {
      ...props,
      items: [{ ...task, progress: { summary: 'Checked 3 of 5 files' } }]
    })
  )
  await click(get(container, 'button'))
  const line = get(container, 'p')
  expect(line.textContent).toBe('Checked 3 of 5 files')
  expect(line.getAttribute('title')).toBe('Checked 3 of 5 files')
  expect(line.classList.contains('truncate')).toBe(true)
  rerender(createElement(BackgroundStrip, { ...props, items: [task] }))
  expect(container.querySelector('li p')).toBeNull()
})

it('lists only spawned sessions that run, queue or need you', async () => {
  const helpers: SpawnedHelper[] = (['running', 'queued', 'idle', 'error', 'stopped'] as const).map(
    (status) => ({
      session: sessionOf(status, { status }),
      label: status,
      needsYou: false
    })
  )
  helpers.push({ session: sessionOf('asking'), label: 'asking', needsYou: true })
  const props = { sessionId: 'parent', requests: [], items: [] }
  const { container, rerender } = render(createElement(BackgroundStrip, { ...props, helpers }))
  expect(container.textContent).toBe('1 waiting for you·2 sessions running')
  await click(get(container, 'button'))
  expect([...container.querySelectorAll('li b')].map((row) => row.textContent)).toEqual([
    'running',
    'queued',
    'asking'
  ])
  rerender(createElement(BackgroundStrip, { ...props, helpers: helpers.slice(2, 5) }))
  expect(container.innerHTML).toBe('')
})

it('a finished spawned session leaves the strip but stays in the sidebar and in Idle', () => {
  mockMoly({})
  const state = defaultState()
  state.projects = [
    {
      id: 'project',
      spaceId: state.spaces[0].id,
      name: 'Repo',
      slug: 'repo',
      repoPath: '/repo',
      secrets: [],
      overrides: {}
    }
  ]
  state.tasks = [taskOf('task')]
  const parent = sessionOf('parent', { taskId: 'task', agent: 'codex' })
  const child = sessionOf('child', {
    taskId: 'task',
    spawnedBySessionId: parent.id,
    status: 'running',
    unread: true
  })
  state.sessions = [parent, child]
  const props = { sessionId: parent.id, requests: [], items: [] }
  const view = render(
    createElement(BackgroundStrip, {
      ...props,
      helpers: [{ session: child, label: 'Claude', needsYou: false }]
    })
  )
  expect(view.container.textContent).toBe('1 session running')
  const finished = { ...child, status: 'idle' as const }
  state.sessions = [parent, finished]
  view.rerender(
    createElement(BackgroundStrip, {
      ...props,
      helpers: [{ session: finished, label: 'Claude', needsYou: false }]
    })
  )
  expect(view.container.innerHTML).toBe('')
  stubResizeObserver()
  stubScrollIntoView()
  useMoly.setState({ state, emptySpaceId: state.spaces[0].id })
  expect(render(createElement(Sidebar, { state })).container.innerHTML).toContain(
    'aria-label="Open Claude"'
  )
  useMoly.setState({
    boardView: { page: 'idle', spaceId: null },
    hiddenResults: [resultKey(finished)]
  })
  expect(render(createElement(Board, { state })).container.textContent).toContain(en.idle.review)
})

const backgroundTask: BackgroundItem = {
  taskType: 'shell',
  id: 'task',
  kind: 'task',
  name: 'Server',
  state: 'running',
  canStop: true,
  startedAt: null,
  usage: null,
  context: null
}

afterEach(() => {
  useMoly.setState({ state: null, actionErrors: {}, backgroundOpen: false, hiddenResults: [] })
  vi.useRealTimers()
})

it('Stop sessions and Stop tasks cover only what can be stopped, without cancelling the parent', async () => {
  const stopBackground = vi.fn().mockResolvedValue(undefined)
  mockMoly({ stopBackground })
  const helpers: SpawnedHelper[] = (['running', 'queued', 'idle'] as const).map((status) => ({
    session: sessionOf(status, { status }),
    label: status,
    needsYou: status === 'idle'
  }))
  const items: BackgroundItem[] = [
    backgroundTask,
    { ...backgroundTask, id: 'paused', state: 'paused' },
    { ...backgroundTask, id: 'unsupported', canStop: false },
    { ...backgroundTask, id: 'finished', state: 'completed' },
    { ...backgroundTask, id: 'builtin', kind: 'helper' }
  ]
  const props = { sessionId: 'parent', requests: [], helpers, items }
  const { container, rerender } = render(createElement(BackgroundStrip, props))
  expect(container.querySelectorAll('button')).toHaveLength(1)
  await click(get(container, 'button'))
  await click(button(container, en.background.stopSessions))
  await click(button(container, en.background.stopTasks))
  expect(stopBackground.mock.calls).toEqual([
    ['parent', ['running', 'queued'], []],
    ['parent', [], ['task', 'paused']]
  ])
  rerender(
    createElement(BackgroundStrip, { ...props, helpers: helpers.slice(2), items: items.slice(2) })
  )
  expect(() => button(container, en.background.stopSessions)).toThrow()
  expect(() => button(container, en.background.stopTasks)).toThrow()
})

it('the collapsed row stands still, and takes the waiting shape when work waits for you', () => {
  const props = { sessionId: 'parent', requests: [], items: [backgroundTask] }
  const { container, rerender } = render(createElement(BackgroundStrip, { ...props, helpers: [] }))
  expect(container.querySelector('svg.lucide-layers')).not.toBeNull()
  expect(container.querySelector('.glyph-spin')).toBeNull()
  rerender(
    createElement(BackgroundStrip, {
      ...props,
      helpers: [{ session: sessionOf('asking'), label: 'asking', needsYou: true }]
    })
  )
  expect(container.querySelector('svg.lucide-layers')).toBeNull()
  expect(container.querySelector('svg')?.getAttribute('aria-label')).toBe(en.status.waiting)
})

it('in the opened list only lines that are not running carry a state shape', async () => {
  const helpers: SpawnedHelper[] = (['running', 'queued'] as const).map((status) => ({
    session: sessionOf(status, { status }),
    label: status,
    needsYou: false
  }))
  const items: BackgroundItem[] = [
    backgroundTask,
    { ...backgroundTask, id: 'paused', state: 'paused' }
  ]
  const { container } = render(
    createElement(BackgroundStrip, { sessionId: 'parent', requests: [], helpers, items })
  )
  await click(get(container, 'button'))
  expect(
    [...container.querySelectorAll('li')].map(
      (row) => row.querySelector('svg[role="img"]')?.getAttribute('aria-label') ?? null
    )
  ).toEqual([null, en.status.queued, null, en.status.paused])
})

const child = (id: string, name: string): SpawnedHelper => ({
  session: sessionOf(id, { status: 'running', name }),
  label: name,
  needsYou: false
})

it('lists sessions and background tasks as two headed groups and hides an empty one', async () => {
  const props = { sessionId: 'parent', requests: [] }
  const both = render(
    createElement(BackgroundStrip, {
      ...props,
      helpers: [child('c1', 'Reviewer')],
      items: [backgroundTask]
    })
  )
  await click(get(both.container, 'button'))
  const groups = [...both.container.querySelectorAll('[role="group"]')]
  expect(groups.map((group) => group.querySelector('h3')?.textContent)).toEqual([
    en.background.sessions,
    en.background.tasks
  ])
  expect(groups[0].textContent).toContain('Reviewer')
  expect(groups[0].textContent).not.toContain('Server')
  expect(groups[1].textContent).toContain('Server')
  both.rerender(createElement(BackgroundStrip, { ...props, helpers: [], items: [backgroundTask] }))
  expect([...both.container.querySelectorAll('h3')].map((head) => head.textContent)).toEqual([
    en.background.tasks
  ])
  expect(button(both.container, en.background.stopTasks)).toBeTruthy()
  expect(() => button(both.container, en.background.stopSessions)).toThrow()
})

it('Stop tasks leaves the sessions running and Stop sessions leaves the tasks', async () => {
  const stopBackground = vi.fn().mockResolvedValue(undefined)
  mockMoly({ stopBackground })
  const { container } = render(
    createElement(BackgroundStrip, {
      sessionId: 'parent',
      requests: [],
      helpers: [child('c1', 'Reviewer'), child('c2', 'Builder')],
      items: [backgroundTask, { ...backgroundTask, id: 'second', name: 'Watch' }]
    })
  )
  await click(get(container, 'button'))
  await click(button(container, en.background.stopTasks))
  expect(stopBackground.mock.calls).toEqual([['parent', [], ['task', 'second']]])
  await click(button(container, en.background.stopSessions))
  expect(stopBackground.mock.calls.at(-1)).toEqual(['parent', ['c1', 'c2'], []])
  await click(button(container, en.background.stopLabel.replace('{name}', 'Builder')))
  expect(stopBackground.mock.calls.at(-1)).toEqual(['parent', ['c2'], []])
  await click(button(container, en.background.stopLabel.replace('{name}', 'Server')))
  expect(stopBackground.mock.calls.at(-1)).toEqual(['parent', [], ['task']])
})

it('a failed stop shows through the parent error path', async () => {
  const state = defaultState()
  state.sessions = [sessionOf('parent')]
  useMoly.setState({ state, actionErrors: {} })
  mockMoly({ stopBackground: vi.fn().mockRejectedValue(new Error('Stop failed')) })
  const { container } = render(
    createElement(BackgroundStrip, {
      sessionId: 'parent',
      requests: [],
      helpers: [child('c1', 'Child')],
      items: [backgroundTask]
    })
  )
  await click(get(container, 'button'))
  await click(button(container, en.background.stopTasks))
  expect(useMoly.getState().actionErrors.parent).toBe('Stop failed')
})

it('says on a built-in helper row that it cannot be stopped on its own', async () => {
  const { container } = render(
    createElement(BackgroundStrip, {
      sessionId: 'parent',
      requests: [],
      helpers: [],
      items: [{ ...backgroundTask, kind: 'helper' }]
    })
  )
  await click(get(container, 'button[aria-expanded]'))
  const row = get(container, 'li')
  expect(row.textContent).toContain(en.background.helperCannotStop)
  expect(row.querySelector('button')).toBeNull()
  expect(() => button(container, en.background.stopTasks)).toThrow()
})

const strip = {
  sessionId: 'parent',
  requests: [],
  helpers: []
}

it('a task row carries no agent-waiting flag', async () => {
  const { container } = render(
    createElement(BackgroundStrip, { ...strip, items: [backgroundTask] })
  )
  await click(get(container, 'button'))
  expect(get(container, 'li').textContent).not.toMatch(/isn.t waiting/i)
})

it('opens a task to its command and the last lines of its output, read until the row closes', async () => {
  vi.useFakeTimers()
  const taskOutput = vi.fn().mockResolvedValue('building\nstep 1')
  mockMoly({ taskOutput })
  const item = { ...backgroundTask, command: 'npm run build', hasOutput: true as const }
  const { container } = render(createElement(BackgroundStrip, { ...strip, items: [item] }))
  await click(get(container, 'button'))
  await click(button(container, en.background.openLabel.replace('{name}', 'Server')))
  expect(container.textContent).toContain('npm run build')
  expect(container.textContent).toContain('step 1')
  expect(taskOutput).toHaveBeenCalledWith('parent', 'task')
  taskOutput.mockResolvedValue('building\nstep 2')
  await act(() => vi.advanceTimersByTimeAsync(2000))
  expect(container.textContent).toContain('step 2')
  await click(button(container, en.background.openLabel.replace('{name}', 'Server')))
  const reads = taskOutput.mock.calls.length
  await act(() => vi.advanceTimersByTimeAsync(10_000))
  expect(taskOutput).toHaveBeenCalledTimes(reads)
})

it('a task with a command and no output opens to the command alone; one with neither does not open', async () => {
  const taskOutput = vi.fn()
  mockMoly({ taskOutput })
  const { container } = render(
    createElement(BackgroundStrip, {
      ...strip,
      items: [
        { ...backgroundTask, command: 'sleep 99' },
        { ...backgroundTask, id: 'bare', name: 'Bare' }
      ]
    })
  )
  await click(get(container, 'button'))
  await click(button(container, en.background.openLabel.replace('{name}', 'Server')))
  expect(container.textContent).toContain('sleep 99')
  expect(container.textContent).not.toContain(en.background.output)
  expect(taskOutput).not.toHaveBeenCalled()
  expect(container.querySelectorAll('li button[aria-expanded]')).toHaveLength(1)
})

it('Ask sends the question about that task', async () => {
  const askTask = vi.fn().mockResolvedValue(undefined)
  mockMoly({ askTask })
  const { container } = render(
    createElement(BackgroundStrip, {
      ...strip,
      items: [backgroundTask, { ...backgroundTask, id: 'second', name: 'Watch' }]
    })
  )
  await click(get(container, 'button'))
  await click(button(container, en.background.askLabel.replace('{name}', 'Watch')))
  expect(askTask.mock.calls).toEqual([['parent', 'second']])
})

it('the background shortcut opens and closes the strip', async () => {
  const { container } = render(
    createElement(BackgroundStrip, { ...strip, items: [backgroundTask] })
  )
  expect(container.querySelector('li')).toBeNull()
  await act(async () => toggleBackground())
  expect(container.querySelector('li')).not.toBeNull()
  await act(async () => toggleBackground())
  expect(container.querySelector('li')).toBeNull()
})

it('skips output polls while a read is pending and resumes after it settles', async () => {
  vi.useFakeTimers()
  let finish: (text: string) => void = () => {}
  const pending = new Promise<string>((resolve) => {
    finish = resolve
  })
  const taskOutput = vi.fn().mockReturnValueOnce(pending).mockResolvedValue('next')
  mockMoly({ taskOutput })
  const { container } = render(
    createElement(BackgroundStrip, {
      ...strip,
      items: [{ ...backgroundTask, hasOutput: true }]
    })
  )
  await click(get(container, 'button'))
  await click(button(container, en.background.openLabel.replace('{name}', 'Server')))
  await act(() => vi.advanceTimersByTimeAsync(6000))
  expect(taskOutput).toHaveBeenCalledTimes(1)
  await act(async () => finish('first'))
  await act(() => vi.advanceTimersByTimeAsync(1500))
  expect(taskOutput).toHaveBeenCalledTimes(2)
  expect(container.textContent).toContain('next')
})
