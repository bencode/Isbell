// The keys a touch keyboard lacks, as the bytes a terminal program expects from them.

export type BarKey =
  | 'esc'
  | 'interrupt'
  | 'tab'
  | 'backTab'
  | 'shiftLeft'
  | 'up'
  | 'down'
  | 'left'
  | 'right'
  | 'enter'

const PLAIN: Partial<Record<BarKey, string>> = {
  esc: '\x1b',
  interrupt: '\x03',
  tab: '\t',
  backTab: '\x1b[Z',
  shiftLeft: '\x1b[1;2D',
  enter: '\r',
}
const ARROW: Partial<Record<BarKey, string>> = { up: 'A', down: 'B', right: 'C', left: 'D' }

/** What a key on the bar sends; arrows follow the program's cursor-key mode (DECCKM). */
export const barKeyBytes = (key: BarKey, appCursor: boolean): string =>
  PLAIN[key] ?? `${appCursor ? '\x1bO' : '\x1b['}${ARROW[key]}`
