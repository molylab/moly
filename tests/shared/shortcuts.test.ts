import { describe, expect, it } from 'vitest'
import {
  defaultShortcuts,
  modHeld,
  numberRowShortcut,
  normalizeShortcuts,
  shortcutConflict,
  shortcutFromKey,
  shortcutLabel,
  shortcutToRecord,
  validShortcuts
} from '../../src/shared/shortcuts'

const press = { metaKey: false, ctrlKey: false, altKey: false, shiftKey: false }

describe('default shortcuts', () => {
  it('keeps the macOS table as it was', () => {
    expect(defaultShortcuts('mac')).toEqual({
      space1: 'Meta+1',
      space2: 'Meta+2',
      space3: 'Meta+3',
      space4: 'Meta+4',
      space5: 'Meta+5',
      space6: 'Meta+6',
      space7: 'Meta+7',
      space8: 'Meta+8',
      space9: 'Meta+9',
      chatTextIncrease: 'Meta++',
      chatTextDecrease: 'Meta+-',
      chatTextReset: 'Meta+Alt+0',
      board: 'Meta+0',
      palette: 'Meta+k',
      find: 'Meta+f',
      sidebar: 'Meta+\\',
      background: 'Alt+b',
      back: 'Meta+[',
      sessionSwitch: 'Control+tab'
    })
  })

  it('uses Ctrl on Windows, never the Windows key or Ctrl+Alt, and passes its own validation', () => {
    const windows = defaultShortcuts('windows')
    const bindings = Object.values(windows)
    expect(windows.palette).toBe('Control+k')
    expect(windows.chatTextReset).toBe('Alt+0')
    expect(bindings.filter((binding) => binding.startsWith('Meta+'))).toEqual([])
    expect(bindings.filter((binding) => binding.includes('Control+Alt+'))).toEqual([])
    expect(new Set(bindings).size).toBe(bindings.length)
    expect(validShortcuts(windows, 'windows')).toBe(true)
  })

  it('hands out a copy, so a caller cannot change the defaults', () => {
    defaultShortcuts('windows').palette = 'Control+j'
    expect(defaultShortcuts('windows').palette).toBe('Control+k')
  })
})

describe('shortcutFromKey', () => {
  it.each([
    ['х', 'BracketLeft', '['],
    ['ґ', 'Backslash', '\\'],
    ['ж', 'Semicolon', ';']
  ])('handles Cyrillic punctuation positions %s on %s', (key, code, expected) => {
    expect(shortcutFromKey({ ...press, key, code, metaKey: true }, 'mac')).toBe(
      expected ? `Meta+${expected}` : null
    )
  })
  it.each([
    ['к', 'KeyR', 'r'],
    ['л', 'KeyK', 'k'],
    ['а', 'KeyF', 'f']
  ])('uses the physical key for %s on %s', (key, code, expected) => {
    expect(shortcutFromKey({ ...press, key, code, ctrlKey: true }, 'windows')).toBe(
      `Control+${expected}`
    )
  })

  it('keeps the typed Latin key when the physical position differs', () => {
    expect(shortcutFromKey({ ...press, key: 'a', code: 'KeyQ', ctrlKey: true }, 'windows')).toBe(
      'Control+a'
    )
    expect(shortcutFromKey({ ...press, key: 'k', code: 'KeyV', metaKey: true }, 'mac')).toBe(
      'Meta+k'
    )
  })

  it.each([
    ['&', 'Digit1', '1'],
    ['é', 'Digit2', '2'],
    ['"', 'Digit3', '3'],
    ["'", 'Digit4', '4'],
    ['(', 'Digit5', '5'],
    ['-', 'Digit6', '6'],
    ['è', 'Digit7', '7'],
    ['_', 'Digit8', '8'],
    ['ç', 'Digit9', '9'],
    ['à', 'Digit0', '0']
  ])('reads French number row %s on %s', (key, code, expected) => {
    expect(numberRowShortcut({ ...press, key, code, ctrlKey: true }, 'windows')).toBe(
      `Control+${expected}`
    )
  })

  it('records shifted French digits without the Shift that the layout adds', () => {
    expect(
      shortcutToRecord(
        { ...press, key: '1', code: 'Digit1', ctrlKey: true, shiftKey: true },
        'windows'
      )
    ).toBe('Control+1')
    expect(
      shortcutToRecord(
        { ...press, key: '6', code: 'Digit6', ctrlKey: true, shiftKey: true },
        'windows'
      )
    ).toBe('Control+6')
    expect(
      shortcutToRecord(
        { ...press, key: '0', code: 'Digit0', ctrlKey: true, shiftKey: true },
        'windows'
      )
    ).toBe('Control+0')
  })

  it('records French symbols as typed and keeps QWERTY shifts', () => {
    expect(shortcutToRecord({ ...press, key: '&', code: 'Digit1', ctrlKey: true }, 'windows')).toBe(
      'Control+&'
    )
    expect(shortcutToRecord({ ...press, key: '-', code: 'Digit6', ctrlKey: true }, 'windows')).toBe(
      'Control+-'
    )
    expect(
      shortcutToRecord(
        { ...press, key: '!', code: 'Digit1', ctrlKey: true, shiftKey: true },
        'windows'
      )
    ).toBe('Control+Shift+!')
  })

  it('does not infer letters from unrelated keys or missing codes', () => {
    expect(
      shortcutFromKey({ ...press, key: 'ж', code: 'F13', ctrlKey: true }, 'windows')
    ).toBeNull()
    expect(shortcutFromKey({ ...press, key: 'ж', ctrlKey: true }, 'windows')).toBeNull()
    expect(shortcutFromKey({ ...press, key: 'к', code: 'KeyK' }, 'windows')).toBeNull()
  })

  it('keeps shifted digits and unrelated punctuation distinct', () => {
    expect(
      shortcutFromKey(
        { ...press, key: '1', code: 'Digit1', ctrlKey: true, shiftKey: true },
        'windows'
      )
    ).toBe('Control+Shift+1')
    expect(shortcutFromKey({ ...press, key: '&', code: 'Digit7', ctrlKey: true }, 'windows')).toBe(
      'Control+&'
    )
    expect(shortcutFromKey({ ...press, key: '&', code: 'Digit1' }, 'windows')).toBeNull()
  })

  it('recognizes the platform modifier for Cyrillic shortcuts', () => {
    expect(shortcutFromKey({ ...press, key: 'Л', code: 'KeyK', metaKey: true }, 'mac')).toBe(
      'Meta+k'
    )
    expect(shortcutFromKey({ ...press, key: 'а', code: 'KeyF', ctrlKey: true }, 'windows')).toBe(
      'Control+f'
    )
  })

  it('reads Ctrl on Windows and ignores the Windows key', () => {
    expect(shortcutFromKey({ ...press, key: 'k', ctrlKey: true }, 'windows')).toBe('Control+k')
    expect(shortcutFromKey({ ...press, key: 'k', metaKey: true }, 'windows')).toBeNull()
    expect(
      shortcutFromKey({ ...press, key: 'k', metaKey: true, ctrlKey: true }, 'windows')
    ).toBeNull()
    expect(shortcutFromKey({ ...press, key: 'k', metaKey: true }, 'mac')).toBe('Meta+k')
  })

  it('treats Ctrl+Alt as typing on Windows only', () => {
    const altGr = { ...press, key: 'q', code: 'KeyQ', ctrlKey: true, altKey: true }
    expect(shortcutFromKey(altGr, 'windows')).toBeNull()
    expect(shortcutFromKey(altGr, 'mac')).toBe('Control+Alt+q')
  })
})

describe('shortcutLabel', () => {
  it.each([
    ['Control+k', 'windows', 'Ctrl+K'],
    ['Control+Shift+tab', 'windows', 'Ctrl+Shift+Tab'],
    ['Alt+0', 'windows', 'Alt+0'],
    ['Control++', 'windows', 'Ctrl++'],
    ['Meta+k', 'mac', '⌘K'],
    ['Meta+Alt+0', 'mac', '⌘⌥0'],
    ['Control+Shift+tab', 'mac', '⌃⇧Tab']
  ] as const)('labels %s on %s as %s', (binding, platform, label) => {
    expect(shortcutLabel(binding, platform)).toBe(label)
  })
})

describe('saved shortcuts', () => {
  it('turns a state file copied from a Mac into the Windows defaults', () => {
    expect(normalizeShortcuts(defaultShortcuts('mac'), 'windows')).toEqual(
      defaultShortcuts('windows')
    )
  })

  it('keeps a custom Mac binding on the Mac and a custom Ctrl binding on Windows', () => {
    const mac = { ...defaultShortcuts('mac'), board: 'Meta+b' }
    expect(normalizeShortcuts(mac, 'mac')).toEqual(mac)
    const windows = { ...defaultShortcuts('windows'), board: 'Control+b' }
    expect(normalizeShortcuts(windows, 'windows')).toEqual(windows)
  })

  it('refuses the Windows key and Ctrl+Alt on Windows only', () => {
    const windows = defaultShortcuts('windows')
    expect(validShortcuts({ ...windows, board: 'Meta+b' }, 'windows')).toBe(false)
    expect(validShortcuts({ ...windows, board: 'Control+Alt+b' }, 'windows')).toBe(false)
    expect(validShortcuts({ ...defaultShortcuts('mac'), board: 'Control+Alt+b' }, 'mac')).toBe(true)
  })
})

it('reserves each system’s menu accelerators', () => {
  const windows = defaultShortcuts('windows')
  expect(shortcutConflict(windows, 'palette', 'Control+w', 9, 'windows')).toBe('nativeMenu')
  expect(shortcutConflict(windows, 'palette', 'Alt+f4', 9, 'windows')).toBe('nativeMenu')
  expect(shortcutConflict(defaultShortcuts('mac'), 'palette', 'Meta+w', 9, 'mac')).toBe(
    'nativeMenu'
  )
  expect(shortcutConflict(windows, 'palette', 'Meta+w', 9, 'windows')).toBeUndefined()
})

it('modHeld follows the platform modifier and not AltGr', () => {
  expect(modHeld({ metaKey: false, ctrlKey: true, altKey: false }, 'windows')).toBe(true)
  expect(modHeld({ metaKey: false, ctrlKey: true, altKey: false }, 'mac')).toBe(false)
  expect(modHeld({ metaKey: false, ctrlKey: true, altKey: true }, 'windows')).toBe(false)
  expect(modHeld({ metaKey: true, ctrlKey: true, altKey: false }, 'windows')).toBe(false)
  expect(modHeld({ metaKey: true, ctrlKey: false, altKey: false }, 'mac')).toBe(true)
})
