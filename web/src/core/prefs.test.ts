import { expect, test, vi } from 'vitest'

test('takes in the shares another tab joined, and leaves its layout alone', async () => {
  const kept = new Map<string, string>()
  const page = new EventTarget()
  vi.stubGlobal('window', page)
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => kept.set(key, value),
  })
  const { joinShare, leaveShare, toggleLeft, updateLocal } = await import('./prefs')
  const otherTab = (key: string, value: unknown) => {
    kept.set(key, JSON.stringify(value))
    page.dispatchEvent(Object.assign(new Event('storage'), { key }))
  }
  const shut = () => JSON.parse(kept.get('isbell.layout') ?? '{}').leftShut
  toggleLeft()
  const was = shut()

  joinShare('old')
  otherTab('isbell.sharesJoined', ['old', 'new'])
  leaveShare('old')
  expect(kept.get('isbell.sharesJoined')).toBe('["new"]')

  otherTab('isbell.layout', { leftShut: !was })
  updateLocal(l => ({ layout: l.layout }))
  expect(shut()).toBe(was)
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

test('the sessions column is kept as left beside each tab, at one width', async () => {
  const { rememberList, setLeft } = await import('./prefs')
  const layout = () => JSON.parse(localStorage.getItem('isbell.layout') ?? '{}')
  setLeft('projects')
  rememberList(false, 310)
  setLeft('agents')
  rememberList(false)
  rememberList(true)
  expect(layout()).toMatchObject({ listShut: { agents: true, projects: false }, listWidth: 310 })
  setLeft('projects')
  rememberList(true)
  setLeft('agents')
  rememberList(false)
  expect(layout()).toMatchObject({ listShut: { agents: false, projects: true }, listWidth: 310 })
})

test('each tab of the left column has a width of its own, within its own bounds', async () => {
  const { setLeftWidth } = await import('./prefs')
  const widths = () => JSON.parse(localStorage.getItem('isbell.layout') ?? '{}').leftWidth
  setLeftWidth('agents', 350.4)
  setLeftWidth('projects', 9000)
  expect(widths()).toEqual({ agents: 350, projects: 400 })
  setLeftWidth('projects', 0)
  expect(widths()).toEqual({ agents: 350, projects: 196 })
})

test('a layout kept while the agents were on the right opens with them on the left', async () => {
  localStorage.setItem(
    'isbell.layout',
    JSON.stringify({ rail: true, rightViews: ['agents', 'tasks'], wrap: true }),
  )
  vi.resetModules()
  const { setLeftWidth } = await import('./prefs')
  setLeftWidth('agents', 9000)
  expect(JSON.parse(localStorage.getItem('isbell.layout') ?? '{}')).toMatchObject({
    rightViews: ['tasks'],
    leftShut: false,
    left: 'agents',
    listShut: { agents: true, projects: false },
    leftWidth: { agents: 520, projects: 196 },
    wrap: true,
  })
})
