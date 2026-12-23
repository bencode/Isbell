import { describe, expect, it } from 'vitest'
import {
  type Combo,
  comboKeys,
  GROUPS,
  type KeyLike,
  matches,
  OURS,
  type Shortcut,
  THEIRS,
} from './shortcuts'

const press = (key: string, more: Partial<KeyLike> = {}): KeyLike => ({
  key,
  code: '',
  isComposing: false,
  keyCode: 0,
  metaKey: false,
  ctrlKey: false,
  shiftKey: false,
  altKey: false,
  ...more,
})
const [find] = OURS.find.keys
const [list] = OURS.list.keys
const [view] = OURS.view.keys
const [stop] = OURS.stop.keys
const [openTab] = OURS.openTab.keys

describe('matches', () => {
  it('takes ⌘ on a Mac and Ctrl elsewhere', () => {
    expect(matches(find, press('k', { metaKey: true }), true)).toBe(true)
    expect(matches(find, press('k', { ctrlKey: true }), true)).toBe(false)
    expect(matches(find, press('k', { ctrlKey: true }), false)).toBe(true)
    expect(matches(find, press('k', { metaKey: true }), false)).toBe(false)
  })

  it('takes Ctrl on both where the key has it', () => {
    for (const mac of [true, false]) expect(matches(view, press('`', { ctrlKey: true }), mac)).toBe(true)
  })

  it('takes no modifier more and none less', () => {
    const held = { metaKey: true, shiftKey: true }
    expect(matches(openTab, press('Enter', held), true)).toBe(true)
    expect(matches(openTab, press('Enter', { metaKey: true }), true)).toBe(false)
    expect(matches(openTab, press('Enter', { ...held, altKey: true }), true)).toBe(false)
    expect(matches(find, press('K', held), true)).toBe(false)
  })

  it('takes a letter with Caps Lock on', () => {
    expect(matches(find, press('K', { metaKey: true }), true)).toBe(true)
  })

  it("leaves an input method's keys to it, as Safari tells of them too", () => {
    expect(matches(find, press('k', { metaKey: true, isComposing: true }), true)).toBe(false)
    expect(matches(find, press('k', { metaKey: true, keyCode: 229 }), true)).toBe(false)
  })

  it('goes by the place of the key where it gives Chinese punctuation, another script or a dead key', () => {
    expect(matches(stop, press('。', { code: 'Period', metaKey: true }), true)).toBe(true)
    expect(matches(list, press('、', { code: 'Slash', ctrlKey: true }), false)).toBe(true)
    expect(matches(find, press('л', { code: 'KeyK', ctrlKey: true }), false)).toBe(true)
    expect(matches(view, press('Dead', { code: 'Backquote', ctrlKey: true }), false)).toBe(true)
  })

  it('leaves another key at that place alone, as a German ⌘-', () => {
    expect(matches(list, press('-', { code: 'Slash', metaKey: true }), true)).toBe(false)
  })
})

describe('comboKeys', () => {
  it('names the keys as each keyboard has them', () => {
    expect(comboKeys(openTab, true)).toEqual(['⌘', '⇧', '↵'])
    expect(comboKeys(openTab, false)).toEqual(['Ctrl', 'Shift', 'Enter'])
    expect(comboKeys(view, true)).toEqual(['⌃', '`'])
    expect(comboKeys(OURS.voice.keys[0], true)).toEqual(['⌥'])
    expect(comboKeys({ key: '', mod: true }, false)).toEqual(['Ctrl'])
  })
})

it('gives no key two meanings in one place', () => {
  const all: Shortcut[] = [...Object.values(OURS), ...THEIRS]
  for (const mac of [true, false])
    for (const group of GROUPS) {
      const names = all
        .filter(s => s.group === group || s.group === 'everywhere')
        .flatMap(s => s.keys.map((combo: Combo) => comboKeys(combo, mac).join('+')))
      expect(new Set(names).size, `${group}: ${names.join(' ')}`).toBe(names.length)
    }
})
