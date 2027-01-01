import { expect, it } from 'vitest'
import { fitText } from '../../src/renderer/src/components/update/fit-text'

it('keeps a short version at full size and shrinks a longer one to the width', () => {
  expect(fitText('0.1.8', 56, 17)).toBe(17)
  const commit = fitText('bbbbbbb', 56, 17)
  expect(commit).toBeLessThan(fitText('0.1.10', 56, 17))
  expect(commit).toBeCloseTo(12.1, 1)
})
