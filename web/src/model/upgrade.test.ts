import { expect, test } from 'vitest'
import { behind, INSTALL, INSTALL_WINDOWS, installOf } from './upgrade'

test('a machine is behind only when its version is older, part by part', () => {
  expect(behind('0.2.0', '0.3.0')).toBe(true)
  expect(behind('0.9.0', '0.10.0')).toBe(true)
  expect(behind('0.3.0', '0.3.0')).toBe(false)
  expect(behind('0.3.1', '0.3.0')).toBe(false)
  expect(behind('0', '0.3.0')).toBe(false)
})

test('gives a Windows machine its own install command', () => {
  expect(installOf(false)).toBe(INSTALL)
  expect(installOf(true)).toBe(INSTALL_WINDOWS)
})
