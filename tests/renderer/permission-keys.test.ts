import { expect, it } from 'vitest'
import { optionForKey } from '../../src/renderer/src/permission-keys'

const press = { metaKey: false, ctrlKey: false, altKey: false, repeat: false }

it('A and D answer once per press, never on a held key repeating', () => {
  expect(optionForKey({ ...press, key: 'a' }, 'allow', 'reject')).toBe('allow')
  expect(optionForKey({ ...press, key: 'd' }, 'allow', 'reject')).toBe('reject')
  expect(optionForKey({ ...press, key: 'a', repeat: true }, 'allow', 'reject')).toBeUndefined()
  expect(optionForKey({ ...press, key: 'd', repeat: true }, 'allow', 'reject')).toBeUndefined()
})

it('the Board answers with Y and N instead', () => {
  const keys = { allow: 'Y', deny: 'N' }
  expect(optionForKey({ ...press, key: 'y' }, 'allow', 'reject', keys)).toBe('allow')
  expect(optionForKey({ ...press, key: 'n' }, 'allow', 'reject', keys)).toBe('reject')
  expect(optionForKey({ ...press, key: 'a' }, 'allow', 'reject', keys)).toBeUndefined()
})

it('reads physical A and D on Cyrillic layouts', () => {
  expect(optionForKey({ ...press, key: 'ф', code: 'KeyA' }, 'allow', 'reject')).toBe('allow')
  expect(optionForKey({ ...press, key: 'в', code: 'KeyD' }, 'allow', 'reject')).toBe('reject')
})

it('reads physical Y and N for the Board on Cyrillic layouts', () => {
  const keys = { allow: 'Y', deny: 'N' }
  expect(optionForKey({ ...press, key: 'н', code: 'KeyY' }, 'allow', 'reject', keys)).toBe('allow')
  expect(optionForKey({ ...press, key: 'т', code: 'KeyN' }, 'allow', 'reject', keys)).toBe('reject')
})

it('keeps Latin layouts on the typed letter', () => {
  expect(optionForKey({ ...press, key: 'a', code: 'KeyQ' }, 'allow', 'reject')).toBe('allow')
  expect(optionForKey({ ...press, key: 'q', code: 'KeyA' }, 'allow', 'reject')).toBeUndefined()
  expect(optionForKey({ ...press, key: 'e', code: 'KeyD' }, 'allow', 'reject')).toBeUndefined()
  expect(optionForKey({ ...press, key: 'd', code: 'KeyH' }, 'allow', 'reject')).toBe('reject')
})

it('does not fall back to a physical key when the typed key is unusable', () => {
  expect(
    optionForKey({ ...press, key: 'ф', code: 'KeyA', repeat: true }, 'allow', 'reject')
  ).toBeUndefined()
  expect(
    optionForKey({ ...press, key: 'ф', code: 'KeyA', ctrlKey: true }, 'allow', 'reject')
  ).toBeUndefined()
  expect(optionForKey({ ...press, key: 'ф' }, 'allow', 'reject')).toBeUndefined()
})
