// @vitest-environment jsdom
import { act, createElement } from 'react'
import { beforeEach, expect, it, vi } from 'vitest'
import { defaultState } from '../../src/main/store'
import { ChatView } from '../../src/renderer/src/components/ChatView'
import { apply, useMoly } from '../../src/renderer/src/store'
import { t } from '../../src/renderer/src/strings/t'
import {
  button,
  change,
  click,
  get,
  mockMoly,
  render,
  stubResizeObserver,
  stubScrollIntoView
} from '../fixtures/dom'
import type { Task } from '../../src/shared/types'
import { sessionOf, taskOf } from '../fixtures/session'

const controlGoal = vi.fn(async () => ({}))
const FLAG = `button[aria-label="${t('goal.set')}"]` as const
const FIELD = `input[aria-label="${t('goal.setLabel', { agent: 'Claude' })}"]` as const
const FORM = `form[aria-label="${t('goal.label')}"]` as const

beforeEach(() => {
  stubResizeObserver()
  stubScrollIntoView()
  controlGoal.mockClear()
  mockMoly({ controlGoal, getSessionIdentity: async () => null })
  useMoly.setState(useMoly.getInitialState(), true)
})

function chat(patch: Partial<Task> = {}): HTMLDivElement {
  const state = defaultState()
  state.tasks = [taskOf('task', patch)]
  state.sessions = [sessionOf('s', { taskId: 'task' })]
  useMoly.setState({ state })
  function Chat(): React.JSX.Element | null {
    const current = useMoly((store) => store.state)
    return current && createElement(ChatView, { state: current, sessionId: 's' })
  }
  return render(createElement(Chat)).container
}

it('opens the goal form from the flag next to Attach images and keeps the typed goal', async () => {
  const view = chat()
  const flag = get(view, FLAG)
  expect(flag.title).toBe(t('goal.set'))
  expect(button(view, t('images.attach')).nextElementSibling).toBe(flag)
  expect(view.textContent).not.toContain(t('goal.set'))
  expect(view.querySelector(FORM)).toBeNull()

  await click(flag)
  await change(get(view, FIELD), 'Ship it')
  await click(button(view, t('common.cancel')))
  expect(view.querySelector(FORM)).toBeNull()

  await click(get(view, FLAG))
  expect(get(view, FIELD).value).toBe('Ship it')
  expect(get(view, FLAG).getAttribute('aria-expanded')).toBe('true')
  get(view, FIELD).blur()
  await click(get(view, FLAG))
  expect(document.activeElement).toBe(get(view, FIELD))
  act(() => {
    get(view, FIELD).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  })
  expect(view.querySelector(FORM)).toBeNull()
  expect(view.querySelector(FLAG)).not.toBeNull()
})

it('shows the goal row instead of the flag once the goal is set', async () => {
  const view = chat()
  await click(get(view, FLAG))
  await change(get(view, FIELD), 'Ship it')
  await click(button(view, t('goal.save')))
  expect(controlGoal).toHaveBeenCalledWith('s', { type: 'set', objective: 'Ship it' })
  expect(view.querySelector(FORM)).toBeNull()

  const current = useMoly.getState().state ?? defaultState()
  act(() =>
    apply({
      type: 'state',
      state: {
        ...current,
        sessions: [
          sessionOf('s', {
            taskId: 'task',
            goal: { objective: 'Ship it', status: 'active', confirmed: true }
          })
        ]
      }
    })
  )
  expect(get(view, `section[aria-label="${t('goal.label')}"]`).textContent).toContain('Ship it')
  expect(view.querySelector(FLAG)).toBeNull()
})

it('offers no session goal in the orchestrator home chat', () => {
  const view = chat({ orchestratorHome: true })
  expect(view.querySelector(FLAG)).toBeNull()
  expect(view.textContent).not.toContain(t('goal.set'))
})
