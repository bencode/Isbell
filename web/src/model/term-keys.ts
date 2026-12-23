// The keys a touch keyboard lacks, as the bytes a terminal program expects from them; and which keys
// pressed in a terminal are not its program's.

import { type KeyLike, matches, OURS } from './shortcuts'

export type BarKey =
  | 'esc'
  | 'interrupt'
  | 'tab'
  | 'backTab'
  | 'pageUp'
  | 'pageDown'
  | 'up'
  | 'down'
  | 'left'
  | 'right'
  | 'enter'
  | '1'
  | '2'
  | '3'

const PLAIN: Partial<Record<BarKey, string>> = {
  esc: '\x1b',
  interrupt: '\x03',
  tab: '\t',
  backTab: '\x1b[Z',
  pageUp: '\x1b[5~',
  pageDown: '\x1b[6~',
  enter: '\r',
  '1': '1',
  '2': '2',
  '3': '3',
}
const ARROW: Partial<Record<BarKey, string>> = { up: 'A', down: 'B', right: 'C', left: 'D' }

/** What a key on the bar sends; arrows follow the program's cursor-key mode (DECCKM). */
export const barKeyBytes = (key: BarKey, appCursor: boolean): string =>
  PLAIN[key] ?? `${appCursor ? '\x1bO' : '\x1b['}${ARROW[key]}`

/** What an agent takes for a new line in its input, as ⌥↵ sends it. */
export const NEW_LINE = '\x1b\r'

/** Whose a key pressed in a terminal is: a new line for the agent in it, the browser's, to copy or
 * paste, or the terminal's own. Only off a Mac, where ⌘C and ⌘V are not a terminal's keys, does
 * copying take what is the program's: Ctrl+C still interrupts with nothing selected. */
export function terminalKey(
  e: KeyLike,
  { mac, agent, selected }: { mac: boolean; agent: boolean; selected: boolean },
): 'newline' | 'browser' | 'terminal' {
  const is = (id: 'newline' | 'copy' | 'paste') => OURS[id].keys.some(combo => matches(combo, e, mac))
  if (agent && is('newline')) return 'newline'
  if (!mac && ((selected && is('copy')) || is('paste'))) return 'browser'
  return 'terminal'
}
