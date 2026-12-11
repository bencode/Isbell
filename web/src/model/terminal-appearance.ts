// How a terminal looks: its theme, palettes and text size. Pure, so the settings store and tests
// can use it without bringing in xterm or React.

export type TerminalTheme = 'auto' | 'light' | 'dark'
export type ResolvedTerminalTheme = 'light' | 'dark'

export type TerminalAppearance = {
  /** 'auto' follows the app's own theme. */
  theme: TerminalTheme
  fontSize: number
}

/** Matches xterm's ITheme fields without pulling xterm into model/. */
export type TerminalPalette = {
  background: string
  foreground: string
  cursor: string
  cursorAccent: string
  selectionBackground: string
  black: string
  red: string
  green: string
  yellow: string
  blue: string
  magenta: string
  cyan: string
  white: string
  brightBlack: string
  brightRed: string
  brightGreen: string
  brightYellow: string
  brightBlue: string
  brightMagenta: string
  brightCyan: string
  brightWhite: string
}

export type TerminalLook = {
  palette: TerminalPalette
  /** The least contrast text keeps with what is under it; xterm adjusts text below it. */
  minimumContrastRatio: number
}

export const TERMINAL_THEMES: readonly TerminalTheme[] = ['auto', 'light', 'dark']
export const TERMINAL_FONT_SIZE = { min: 11, max: 18, base: 13 } as const

export const DEFAULT_TERMINAL: TerminalAppearance = {
  theme: 'dark',
  fontSize: TERMINAL_FONT_SIZE.base,
}

/** Bright black is the shade a program lays under text where it cannot learn the background
 * (herdr answers no OSC 11), as Codex does under your messages, so in each theme it sits only a
 * step away from the background; as text, xterm moves it to `minimumContrastRatio`. On paper, the
 * higher 4.5 ratio keeps dim text (whose threshold xterm halves) and light truecolor text readable. */
export const TERMINAL_LOOKS: Record<ResolvedTerminalTheme, TerminalLook> = {
  dark: {
    minimumContrastRatio: 3,
    palette: {
      background: '#0d121b',
      foreground: '#e9e5d9',
      cursor: '#8fb0ff',
      cursorAccent: '#0d121b',
      selectionBackground: '#1c2747',
      black: '#283143',
      red: '#f08a80',
      green: '#6fd39a',
      yellow: '#e6b45e',
      blue: '#8fb0ff',
      magenta: '#d39be0',
      cyan: '#7fc8cf',
      white: '#c9c5ba',
      brightBlack: '#2a303c',
      brightRed: '#ffa69d',
      brightGreen: '#8fe3b2',
      brightYellow: '#f2c77c',
      brightBlue: '#adc6ff',
      brightMagenta: '#e3b5ec',
      brightCyan: '#9edbe1',
      brightWhite: '#e9e5d9',
    },
  },
  light: {
    minimumContrastRatio: 4.5,
    palette: {
      background: '#faf8f3',
      foreground: '#1c2333',
      cursor: '#1f4fd1',
      cursorAccent: '#faf8f3',
      selectionBackground: '#d5e1fc',
      black: '#1c2333',
      red: '#b3261e',
      green: '#236e43',
      yellow: '#8c5310',
      blue: '#1f4fd1',
      magenta: '#8b2f8f',
      cyan: '#0f6b75',
      white: '#5b6375',
      brightBlack: '#e6e1d5',
      brightRed: '#c9342b',
      brightGreen: '#2c8252',
      brightYellow: '#9e6215',
      brightBlue: '#3363e0',
      brightMagenta: '#a23da6',
      brightCyan: '#147d89',
      brightWhite: '#374054',
    },
  },
}

/** Saved settings field by field: each one that is not valid takes its default. */
export function terminalAppearance(
  saved: Partial<Record<keyof TerminalAppearance, unknown>>,
): TerminalAppearance {
  const theme = TERMINAL_THEMES.find(v => v === saved.theme) ?? DEFAULT_TERMINAL.theme
  const size = saved.fontSize
  const fontSize =
    typeof size === 'number' && Number.isFinite(size)
      ? Math.min(TERMINAL_FONT_SIZE.max, Math.max(TERMINAL_FONT_SIZE.min, Math.round(size)))
      : DEFAULT_TERMINAL.fontSize
  return { theme, fontSize }
}

/** Resolves a terminal's theme choice against the app's theme setting and the OS color scheme. */
export function resolveTerminalTheme(
  choice: TerminalTheme,
  appTheme: 'system' | 'light' | 'dark',
  systemDark: boolean,
): ResolvedTerminalTheme {
  if (choice !== 'auto') return choice
  return appTheme === 'dark' || (appTheme === 'system' && systemDark) ? 'dark' : 'light'
}

export const terminalLook = (theme: ResolvedTerminalTheme): TerminalLook => TERMINAL_LOOKS[theme]
