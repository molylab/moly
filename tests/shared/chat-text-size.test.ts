import { expect, it } from 'vitest'
import {
  CHAT_TEXT_DEFAULT,
  CHAT_TEXT_MAX,
  CHAT_TEXT_MIN,
  CHAT_TEXT_STEP,
  nextChatTextSize,
  validChatTextSize
} from '../../src/shared/chat-text-size'

it('accepts every chat text size from the minimum to the maximum in 10% steps', () => {
  for (let size = CHAT_TEXT_MIN; size <= CHAT_TEXT_MAX; size += CHAT_TEXT_STEP)
    expect(validChatTextSize(size)).toBe(true)
})

it.each([
  CHAT_TEXT_MIN - CHAT_TEXT_STEP,
  CHAT_TEXT_MAX + CHAT_TEXT_STEP,
  CHAT_TEXT_MIN + CHAT_TEXT_STEP / 2,
  100.1,
  Number.NaN,
  Number.POSITIVE_INFINITY,
  '100',
  null
])('rejects %s as a chat text size', (size) => {
  expect(validChatTextSize(size)).toBe(false)
})

it('changes chat text size by one step without crossing its limits', () => {
  expect(nextChatTextSize(100, 'chatTextIncrease')).toBe(110)
  expect(nextChatTextSize(100, 'chatTextDecrease')).toBe(90)
  expect(nextChatTextSize(CHAT_TEXT_MAX, 'chatTextIncrease')).toBe(CHAT_TEXT_MAX)
  expect(nextChatTextSize(CHAT_TEXT_MIN, 'chatTextDecrease')).toBe(CHAT_TEXT_MIN)
})

it('resets chat text size to the default', () => {
  expect(nextChatTextSize(180, 'chatTextReset')).toBe(CHAT_TEXT_DEFAULT)
})
