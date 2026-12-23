// The page's keyboard shortcuts, in one table: what a key press is checked against, what a button's
// hint names and what the list in the settings menu shows are all read from it. To change a key,
// change its line here.

/** `mod`: ⌘ on a Mac, Ctrl elsewhere. */
export type Combo = {
  /** As KeyboardEvent.key has it; empty for the modifiers alone. */
  key: string
  /** Where it is on the keyboard, for when another layout or an input method gives another `key`. */
  code?: string
  mod?: true
  ctrl?: true
  shift?: true
  alt?: true
}

export const GROUPS = ['everywhere', 'chat', 'drawer', 'terminal', 'files'] as const

export type Shortcut = {
  group: (typeof GROUPS)[number]
  /** The names of its texts, checked against the locales where they are shown. */
  label: string
  note?: string
  keys: readonly [Combo, ...Combo[]]
}

/** Those the page takes itself. */
export const OURS = {
  find: { group: 'everywhere', label: 'keys.find', keys: [{ key: 'k', code: 'KeyK', mod: true }] },
  list: { group: 'everywhere', label: 'keys.list', keys: [{ key: '/', code: 'Slash', mod: true }] },
  view: { group: 'everywhere', label: 'keys.view', keys: [{ key: '`', code: 'Backquote', ctrl: true }] },
  stop: { group: 'chat', label: 'keys.stop', keys: [{ key: '.', code: 'Period', mod: true }] },
  mode: { group: 'chat', label: 'keys.mode', keys: [{ key: 'Tab', shift: true }] },
  leave: { group: 'chat', label: 'keys.leave', note: 'keys.leaveNote', keys: [{ key: 'Tab' }] },
  openTab: { group: 'drawer', label: 'keys.openTab', keys: [{ key: 'Enter', mod: true, shift: true }] },
  newline: { group: 'terminal', label: 'keys.newline', keys: [{ key: 'Enter', shift: true }] },
  copy: { group: 'terminal', label: 'keys.copy', keys: [{ key: 'c', code: 'KeyC', mod: true }] },
  paste: { group: 'terminal', label: 'keys.paste', keys: [{ key: 'v', code: 'KeyV', mod: true }] },
  // Taken by useVoiceKey: a tap is a press and a release.
  voice: { group: 'terminal', label: 'keys.voice', note: 'keys.voiceNote', keys: [{ key: 'Alt' }] },
} as const satisfies Record<string, Shortcut>

export type ShortcutId = keyof typeof OURS

/** Those of the text fields, the browser and the components, told here only to be listed. */
export const THEIRS = [
  { group: 'chat', label: 'keys.send', keys: [{ key: 'Enter' }] },
  { group: 'chat', label: 'keys.line', keys: [{ key: 'Enter', shift: true }] },
  { group: 'chat', label: 'keys.menus', keys: [{ key: '/' }, { key: '@' }] },
  { group: 'drawer', label: 'keys.close', note: 'keys.closeNote', keys: [{ key: 'Escape' }] },
  { group: 'terminal', label: 'keys.link', keys: [{ key: '', mod: true }] },
  { group: 'files', label: 'keys.search', note: 'keys.searchNote', keys: [{ key: 'f', mod: true }] },
  { group: 'files', label: 'keys.zoom', keys: [{ key: '+' }, { key: '-' }] },
  { group: 'files', label: 'keys.fit', keys: [{ key: '0' }, { key: '1' }] },
] as const satisfies readonly Shortcut[]

/** Whether an input method is composing, whose keys these are; Safari tells of the ↵ that ends it by
 * its keyCode alone. */
export const composing = (e: { isComposing: boolean; keyCode: number }) => e.isComposing || e.keyCode === 229

export type KeyLike = Pick<
  KeyboardEvent,
  'key' | 'code' | 'isComposing' | 'keyCode' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey'
>

// By its place only where the layout has no ASCII for it: on a German keyboard `-` is where `/` is.
const sameKey = (combo: Combo, e: KeyLike) =>
  e.key.toLowerCase() === combo.key.toLowerCase() ||
  (combo.code !== undefined && e.code === combo.code && !/^[\x20-\x7e]$/.test(e.key))

/** Whether `e` presses just that: no other modifier is held. */
export const matches = (combo: Combo, e: KeyLike, mac: boolean) =>
  !composing(e) &&
  sameKey(combo, e) &&
  e.metaKey === (mac && !!combo.mod) &&
  e.ctrlKey === (!!combo.ctrl || (!mac && !!combo.mod)) &&
  e.shiftKey === !!combo.shift &&
  e.altKey === !!combo.alt

const MAC_NAMES: Record<string, string> = { Enter: '↵', Alt: '⌥', Escape: 'Esc', '-': '−' }
const NAMES: Record<string, string> = { Escape: 'Esc', '-': '−' }

/** The keys as they are written on the user's keyboard. */
export function comboKeys({ key, mod, ctrl, shift, alt }: Combo, mac: boolean): string[] {
  const held = mac
    ? [ctrl && '⌃', alt && '⌥', mod && '⌘', shift && '⇧']
    : [(ctrl || mod) && 'Ctrl', alt && 'Alt', shift && 'Shift']
  const name = (mac ? MAC_NAMES : NAMES)[key] ?? (key.length === 1 ? key.toUpperCase() : key)
  return [...held, name].filter(part => !!part) as string[]
}
