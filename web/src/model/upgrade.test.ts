import { expect, test } from 'vitest'
import type { MachineState, MachineUpgrade } from './state'
import { behind, INSTALL, INSTALL_WINDOWS, installOf, upgradeOver } from './upgrade'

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

test('an upgrade is over once a gateway runs that is not on trial', () => {
  const at = (boot: number, phase?: MachineUpgrade['phase']) =>
    ({ boot, ...(phase ? { upgrade: { from: '0.23.0', to: '0.24.0', phase } } : {}) }) as MachineState
  expect(upgradeOver(at(1), 1)).toBe(false)
  // Asked again after one that crashed.
  expect(upgradeOver(at(1, 'crashed'), 1)).toBe(false)
  expect(upgradeOver(at(2, 'trial'), 1)).toBe(false)
  expect(upgradeOver(at(3, 'crashed'), 1)).toBe(true)
  // In place, or cut short; or a gateway that does not tell.
  expect(upgradeOver(at(3), 1)).toBe(true)
})
