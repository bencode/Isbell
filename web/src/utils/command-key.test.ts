import { afterEach, expect, test, vi } from 'vitest'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
})

const heldOn = async (platform: string) => {
  vi.stubGlobal('navigator', { platform })
  const { commandHeld } = await import('./command-key')
  return [
    [false, false],
    [true, false],
    [false, true],
    [true, true],
  ].map(([metaKey = false, ctrlKey = false]) => commandHeld({ metaKey, ctrlKey }))
}

test('the command key is ⌘ on a Mac, whose Ctrl is left alone, and Ctrl elsewhere', async () => {
  expect(await heldOn('MacIntel')).toEqual([false, true, false, false])
  vi.resetModules()
  expect(await heldOn('Win32')).toEqual([false, false, true, false])
})
