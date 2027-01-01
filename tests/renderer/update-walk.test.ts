// @vitest-environment jsdom
import { act, createElement } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { LevelScene } from '../../src/renderer/src/components/update/LevelScene'
import { homesOn, placeUnder, walkStep } from '../../src/renderer/src/components/update/walk'
import type { MolyItem } from '../../src/renderer/src/update-card-view'
import type { Mood } from '../../src/renderer/src/components/moly/MolyArt'
import { render, stubMatchMedia } from '../fixtures/dom'

const CARD = { left: 500, width: 372 }
let width = CARD.width
let resized: () => void

beforeEach(() => {
  width = CARD.width
  vi.useFakeTimers()
  stubMatchMedia(false)
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        resized = callback
      }
      observe = vi.fn()
      disconnect = vi.fn()
    }
  )
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
    () => new DOMRect(CARD.left, 0, width, 200)
  )
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function scene(state: MolyItem['state'], mood: Mood = 'calm'): React.JSX.Element {
  const item: MolyItem = {
    id: 'moly',
    state,
    version: '1.0.1',
    from: '1.0.0',
    title: '',
    line: null,
    news: [],
    actions: []
  }
  return createElement(
    'section',
    { className: 'update-card' },
    createElement(LevelScene, { item, mood })
  )
}

function parts(container: ParentNode): { card: HTMLElement; moly: Element } {
  const card = container.querySelector<HTMLElement>('.update-card')
  const moly = container.querySelector('.level-moly')
  if (!card || !moly) throw new Error('Missing scene')
  return { card, moly }
}

const placeOf = (card: HTMLElement): number => parseFloat(card.style.getPropertyValue('--level-x'))
const pass = (ms: number): void => act(() => void vi.advanceTimersByTime(ms))
const point = (card: HTMLElement, clientX: number): void =>
  act(() => void card.dispatchEvent(new MouseEvent('pointermove', { clientX })))

function setHidden(hidden: boolean): void {
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(hidden)
  act(() => void document.dispatchEvent(new Event('visibilitychange')))
}

it('steps towards the target by the time passed and stops on it', () => {
  expect(walkStep(100, 300, 500, 200)).toBe(200)
  expect(walkStep(300, 100, 500, 200)).toBe(200)
  expect(walkStep(100, 150, 500, 200)).toBe(150)
  expect(walkStep(150, 150, 0, 200)).toBe(150)
})

it('reads the pointer against the card and keeps Moly off its edges', () => {
  expect(placeUnder(700, CARD)).toBe(200)
  expect(placeUnder(500, CARD)).toBe(40)
  expect(placeUnder(900, CARD)).toBe(332)
})

it('keeps her place under the block at the card’s right edge', () => {
  expect(homesOn(372)).toEqual({ ready: 92, updating: 280, failed: 126 })
  expect(homesOn(320).updating).toBe(228)
})

it('asks for frames only while Moly walks', () => {
  const { container, unmount } = render(scene('ready'))
  const { card, moly } = parts(container)
  expect(vi.getTimerCount()).toBe(0)

  point(card, 700)
  pass(100)
  expect(moly.className).toContain('is-walking is-right')
  setHidden(true)
  expect(vi.getTimerCount()).toBe(0)
  const paused = placeOf(card)
  pass(5000)
  setHidden(false)
  pass(50)
  expect(placeOf(card)).toBeLessThan(paused + 20)

  pass(2000)
  expect(placeOf(card)).toBe(200)
  expect(moly.className).toBe('level-moly')
  expect(vi.getTimerCount()).toBe(0)

  point(card, 800)
  expect(vi.getTimerCount()).toBe(1)
  unmount()
  expect(vi.getTimerCount()).toBe(0)
})

it('stands still asleep and walks on to the block from where she stood', () => {
  const { container, rerender } = render(scene('ready'))
  const { card, moly } = parts(container)
  point(card, 700)
  pass(300)
  const place = placeOf(card)
  rerender(scene('ready', 'asleep'))
  expect(vi.getTimerCount()).toBe(0)
  expect(moly.className).toBe('level-moly')

  rerender(scene('updating'))
  expect(placeOf(card)).toBe(place)
  expect(moly.className).toContain('is-walking')
  pass(2000)
  expect(placeOf(card)).toBe(CARD.width - 92)
  expect(moly.className).toContain('is-knocking')
  expect(vi.getTimerCount()).toBe(0)
})

it('follows the block when the card narrows during the update', () => {
  const { container } = render(scene('updating'))
  const { card, moly } = parts(container)
  expect(placeOf(card)).toBe(280)
  width = 320
  act(resized)
  pass(1000)
  expect(placeOf(card)).toBe(228)
  expect(moly.className).toContain('is-knocking')
})

it('goes to the pointer whose only move came while she was asleep', () => {
  const { container, rerender } = render(scene('ready', 'asleep'))
  const { card } = parts(container)
  point(card, 700)
  expect(vi.getTimerCount()).toBe(0)
  rerender(scene('ready'))
  pass(1000)
  expect(placeOf(card)).toBe(200)
})

it('walks to her place beside the fallen block', () => {
  const { container, rerender } = render(scene('updating'))
  const { card } = parts(container)
  rerender(scene('failed', 'worried'))
  pass(1000)
  expect(placeOf(card)).toBe(126)
})

it('stands at the end of the walk at once under reduced motion', () => {
  stubMatchMedia(true)
  const { container, rerender } = render(scene('ready'))
  const { card } = parts(container)
  point(card, 700)
  expect(placeOf(card)).toBe(92)
  rerender(scene('updating'))
  expect(placeOf(card)).toBe(CARD.width - 92)
  expect(vi.getTimerCount()).toBe(0)
})
