import { describe, expect, it } from 'vitest'
import {
  DEFAULT_TERMINAL,
  resolveTerminalTheme,
  TERMINAL_FONT_SIZE,
  TERMINAL_LOOKS,
  terminalAppearance,
  terminalLook,
} from './terminal-appearance'

describe('terminalAppearance', () => {
  it('defaults to dark at the base font size when saved values are missing or invalid', () => {
    expect(terminalAppearance({})).toEqual(DEFAULT_TERMINAL)
    expect(terminalAppearance({ theme: 'paper', fontSize: Number.NaN })).toEqual(DEFAULT_TERMINAL)
    expect(terminalAppearance({ theme: 42, fontSize: '14' })).toEqual(DEFAULT_TERMINAL)
    expect(terminalAppearance({ fontSize: Number.POSITIVE_INFINITY })).toEqual(DEFAULT_TERMINAL)
  })

  it('keeps valid themes and rounds and clamps fontSize into bounds', () => {
    expect(terminalAppearance({ theme: 'light', fontSize: 15.6 })).toEqual({ theme: 'light', fontSize: 16 })
    expect(terminalAppearance({ theme: 'auto', fontSize: 4 })).toEqual({
      theme: 'auto',
      fontSize: TERMINAL_FONT_SIZE.min,
    })
    expect(terminalAppearance({ theme: 'dark', fontSize: 99 })).toEqual({
      theme: 'dark',
      fontSize: TERMINAL_FONT_SIZE.max,
    })
  })
})

describe('resolveTerminalTheme', () => {
  it('honors explicit light and dark regardless of app or system theme', () => {
    expect(resolveTerminalTheme('light', 'dark', true)).toBe('light')
    expect(resolveTerminalTheme('dark', 'light', false)).toBe('dark')
  })

  it('follows app theme when set to auto, falling back to system preference for system', () => {
    expect(resolveTerminalTheme('auto', 'light', true)).toBe('light')
    expect(resolveTerminalTheme('auto', 'dark', false)).toBe('dark')
    expect(resolveTerminalTheme('auto', 'system', false)).toBe('light')
    expect(resolveTerminalTheme('auto', 'system', true)).toBe('dark')
  })
})

describe('terminalLook', () => {
  it('defines matching palette keys and stronger contrast on light paper', () => {
    const dark = terminalLook('dark')
    const light = terminalLook('light')
    expect(Object.keys(light.palette).sort()).toEqual(Object.keys(dark.palette).sort())
    expect(light.minimumContrastRatio).toBeGreaterThan(dark.minimumContrastRatio)
    expect(TERMINAL_LOOKS.dark).toBe(dark)
    expect(TERMINAL_LOOKS.light).toBe(light)
  })
})
