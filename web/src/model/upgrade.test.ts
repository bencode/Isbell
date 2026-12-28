import { expect, test } from 'vitest'
import type { MachineState, MachineUpgrade } from './state'
import { behind, INSTALL, INSTALL_WINDOWS, installOf, outcomeOf, standing } from './upgrade'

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

const machine = (version: string, boot: number, upgrade?: Partial<MachineUpgrade>) =>
  ({
    machine: { version },
    boot,
    ...(upgrade ? { upgrade: { from: '0.23.0', to: '0.24.0', phase: 'trial', ...upgrade } } : {}),
  }) as MachineState

test('an upgrade is done once the new isbell has proved itself, not once it runs', () => {
  expect(outcomeOf(machine('0.23.0', 1), 1)).toBeUndefined()
  expect(outcomeOf(machine('0.24.0', 2, {}), 1)).toEqual({ phase: 'trial', to: '0.24.0' })
  expect(outcomeOf(machine('0.24.0', 2, { phase: 'done' }), 1)).toEqual({ phase: 'done', version: '0.24.0' })
  // A gateway that does not tell.
  expect(outcomeOf(machine('0.24.0', 2), 1)).toEqual({ phase: 'done', version: '0.24.0' })
})

test('a machine back on its old isbell says why', () => {
  const back = machine('0.23.0', 3, { phase: 'back', why: 'crashed' })
  expect(outcomeOf(back, 1)).toEqual({ phase: 'failed', why: 'crashed', to: '0.24.0' })
  expect(standing(back)).toEqual({ phase: 'failed', why: 'crashed', to: '0.24.0' })
  const cut = machine('0.23.0', 3, { phase: 'notSwapped' })
  expect(outcomeOf(cut, 1)).toEqual({ phase: 'failed', why: 'failed', to: '0.24.0' })
  expect(standing(cut)).toBeUndefined()
  expect(standing(machine('0.24.0', 3, { phase: 'done' }))).toBeUndefined()
})

test('a machine that went back has nothing more to say once another isbell was installed', () => {
  const back = { phase: 'back', why: 'crashed' } as const
  expect(standing(machine('0.24.0', 4, back))).toBeUndefined()
  expect(standing(machine('0.25.0', 4, back))).toBeUndefined()
})
