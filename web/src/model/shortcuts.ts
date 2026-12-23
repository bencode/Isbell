// The page's keyboard shortcuts, in one table: what a key press is checked against, what a button's
// hint names and what the list in the settings menu shows are all read from it. To change a key,
// change its line here.

/** `mod`: ⌘ on a Mac, Ctrl elsewhere. */
export type Combo = {
  /** As KeyboardEvent.key has it. */
  key: string
  mod?: true
  shift?: true
}

export const GROUPS = ['everywhere', 'chat', 'drawer', 'terminal'] as const

export type Shortcut = {
  group: (typeof GROUPS)[number]
  /** The names of its texts, checked against the locales where they are shown. */
  label: string
  note?: string
  keys: readonly [Combo, ...Combo[]]
}

/** Those the page takes itself. */
export const OURS = {
  find: { group: 'everywhere', label: 'keys.find', keys: [{ key: 'k', mod: true }] },
  mode: { group: 'chat', label: 'keys.mode', keys: [{ key: 'Tab', shift: true }] },
  leave: { group: 'chat', label: 'keys.leave', note: 'keys.leaveNote', keys: [{ key: 'Tab' }] },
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
] as const satisfies readonly Shortcut[]

/** Whether an input method is composing, whose keys these are; Safari tells of the ↵ that ends it by
 * its keyCode alone. */
export const composing = (e: { isComposing: boolean; keyCode: number }) => e.isComposing || e.keyCode === 229

export type KeyLike = Pick<
  KeyboardEvent,
  'key' | 'isComposing' | 'keyCode' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey'
>

/** Whether `e` presses just that: no other modifier is held. */
export const matches = (combo: Combo, e: KeyLike, mac: boolean) =>
  !composing(e) &&
  e.key.toLowerCase() === combo.key.toLowerCase() &&
  e.metaKey === (mac && !!combo.mod) &&
  e.ctrlKey === (!mac && !!combo.mod) &&
  e.shiftKey === !!combo.shift &&
  !e.altKey

const MAC_NAMES: Record<string, string> = { Enter: '↵', Alt: '⌥', Escape: 'Esc' }
const NAMES: Record<string, string> = { Escape: 'Esc' }

/** The keys as they are written on the user's keyboard. */
export function comboKeys({ key, mod, shift }: Combo, mac: boolean): string[] {
  const held = mac ? [mod && '⌘', shift && '⇧'] : [mod && 'Ctrl', shift && 'Shift']
  const name = (mac ? MAC_NAMES : NAMES)[key] ?? (key.length === 1 ? key.toUpperCase() : key)
  return [...held, name].filter(part => !!part) as string[]
}
