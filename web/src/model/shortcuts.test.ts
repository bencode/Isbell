import { describe, expect, it } from 'vitest'
import { comboKeys, GROUPS, type KeyLike, matches, OURS, THEIRS } from './shortcuts'

const press = (key: string, more: Partial<KeyLike> = {}): KeyLike => ({
  key,
  isComposing: false,
  keyCode: 0,
  metaKey: false,
  ctrlKey: false,
  shiftKey: false,
  altKey: false,
  ...more,
})
const [find] = OURS.find.keys
const [mode] = OURS.mode.keys
const [leave] = OURS.leave.keys

describe('matches', () => {
  it('takes ⌘ on a Mac and Ctrl elsewhere', () => {
    expect(matches(find, press('k', { metaKey: true }), true)).toBe(true)
    expect(matches(find, press('k', { ctrlKey: true }), true)).toBe(false)
    expect(matches(find, press('k', { ctrlKey: true }), false)).toBe(true)
    expect(matches(find, press('k', { metaKey: true }), false)).toBe(false)
  })

  it('takes no modifier more and none less', () => {
    expect(matches(mode, press('Tab', { shiftKey: true }), true)).toBe(true)
    expect(matches(mode, press('Tab'), true)).toBe(false)
    expect(matches(leave, press('Tab', { shiftKey: true }), true)).toBe(false)
    expect(matches(find, press('K', { metaKey: true, shiftKey: true }), true)).toBe(false)
    expect(matches(find, press('k', { metaKey: true, altKey: true }), true)).toBe(false)
  })

  it('takes a letter with Caps Lock on', () => {
    expect(matches(find, press('K', { metaKey: true }), true)).toBe(true)
  })

  it("leaves an input method's keys to it, as Safari tells of them too", () => {
    expect(matches(leave, press('Tab', { isComposing: true }), true)).toBe(false)
    expect(matches(leave, press('Tab', { keyCode: 229 }), true)).toBe(false)
  })
})

it('names the keys as each keyboard has them', () => {
  expect(comboKeys(find, true)).toEqual(['⌘', 'K'])
  expect(comboKeys(find, false)).toEqual(['Ctrl', 'K'])
  expect(comboKeys({ key: 'Enter', shift: true }, true)).toEqual(['⇧', '↵'])
  expect(comboKeys({ key: 'Enter', shift: true }, false)).toEqual(['Shift', 'Enter'])
  expect(comboKeys(OURS.voice.keys[0], true)).toEqual(['⌥'])
})

it('gives no key two meanings in one place', () => {
  const all = [...Object.values(OURS), ...THEIRS]
  for (const group of GROUPS) {
    const names = all
      .filter(s => s.group === group || s.group === 'everywhere')
      .flatMap(s => s.keys.map(combo => comboKeys(combo, false).join('+')))
    expect(new Set(names).size, `${group}: ${names.join(' ')}`).toBe(names.length)
  }
})
