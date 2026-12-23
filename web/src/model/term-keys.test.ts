import { expect, test } from 'vitest'
import type { KeyLike } from './shortcuts'
import { barKeyBytes, terminalKey } from './term-keys'

test('arrows follow the cursor-key mode; the other keys do not', () => {
  expect(barKeyBytes('up', false)).toBe('\x1b[A')
  expect(barKeyBytes('down', true)).toBe('\x1bOB')
  expect(barKeyBytes('left', false)).toBe('\x1b[D')
  expect(barKeyBytes('right', true)).toBe('\x1bOC')
  expect(barKeyBytes('esc', true)).toBe('\x1b')
  expect(barKeyBytes('enter', false)).toBe('\r')
  expect(barKeyBytes('interrupt', false)).toBe('\x03')
  expect(barKeyBytes('2', false)).toBe('2')
  expect(barKeyBytes('backTab', true)).toBe('\x1b[Z')
  expect(barKeyBytes('pageUp', true)).toBe('\x1b[5~')
  expect(barKeyBytes('pageDown', false)).toBe('\x1b[6~')
})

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
const at = { mac: false, agent: true, selected: false }

test('⇧↵ is a new line for an agent, and a shell its own', () => {
  const key = press('Enter', { shiftKey: true })
  for (const mac of [true, false]) {
    expect(terminalKey(key, { ...at, mac })).toBe('newline')
    expect(terminalKey(key, { ...at, mac, agent: false })).toBe('terminal')
    expect(terminalKey(press('Enter'), { ...at, mac })).toBe('terminal')
    expect(terminalKey(press('Enter', { shiftKey: true, isComposing: true }), { ...at, mac })).toBe(
      'terminal',
    )
  }
})

test('off a Mac Ctrl+C copies what is selected, and interrupts with nothing selected', () => {
  const key = press('c', { ctrlKey: true })
  expect(terminalKey(key, { ...at, selected: true })).toBe('browser')
  expect(terminalKey(key, at)).toBe('terminal')
  expect(terminalKey(key, { ...at, mac: true, selected: true })).toBe('terminal')
})

test('off a Mac Ctrl+V pastes; on one it is the terminal’s', () => {
  const key = press('v', { ctrlKey: true })
  expect(terminalKey(key, at)).toBe('browser')
  expect(terminalKey(key, { ...at, mac: true })).toBe('terminal')
})
