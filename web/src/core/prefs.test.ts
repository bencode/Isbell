import { expect, test, vi } from 'vitest'

test('takes in the shares another tab joined, and leaves its layout alone', async () => {
  const kept = new Map<string, string>()
  const page = new EventTarget()
  vi.stubGlobal('window', page)
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => kept.set(key, value),
  })
  const { joinShare, leaveShare, toggleRail, updateLocal } = await import('./prefs')
  const otherTab = (key: string, value: unknown) => {
    kept.set(key, JSON.stringify(value))
    page.dispatchEvent(Object.assign(new Event('storage'), { key }))
  }
  const rail = () => JSON.parse(kept.get('isbell.layout') ?? '{}').rail
  toggleRail()
  const was = rail()

  joinShare('old')
  otherTab('isbell.sharesJoined', ['old', 'new'])
  leaveShare('old')
  expect(kept.get('isbell.sharesJoined')).toBe('["new"]')

  otherTab('isbell.layout', { rail: !was })
  updateLocal(l => ({ layout: l.layout }))
  expect(rail()).toBe(was)
})

test('each project comes back to the worktree its files were last browsed in', async () => {
  const { browseFiles, filesRootOf } = await import('./prefs')
  const tab = () => JSON.parse(localStorage.getItem('isbell.layout') ?? '{}').filesTab
  expect(filesRootOf('app')).toBe('app')
  browseFiles('app', 'app@feat')
  browseFiles('notes', 'notes')
  expect(tab()).toBe('notes')
  expect(filesRootOf('app')).toBe('app@feat')
  browseFiles('app', 'app')
  expect(tab()).toBe('app')
  expect(filesRootOf('app')).toBe('app')
})
