import { describe, expect, test } from 'vitest'
import type { Shell } from './herdr'
import {
  browsable,
  deriveProjects,
  judgeDir,
  lanes,
  needs,
  openedOrder,
  paneKey,
  placedOf,
  projectKey,
} from './projects'
import type { MachineEntry } from './space'
import type { Agent } from './state'

const MID = '0123456789abcdef'

const machine = (agents: Agent[], online = true): MachineEntry => ({
  online,
  state: {
    machine: { id: MID, name: 'mac-mini', hostname: 'mac-mini.local', os: 'macos', version: '0.1.0' },
    boot: 1,
    rev: 1,
    herdr: { status: 'ready' },
    caps: { methods: [], agentKinds: ['codex'] },
    agents,
  },
})

const agent = (
  paneId: string,
  cwd: string,
  status: Agent['status'] = 'working',
  statusSince = 10,
): Agent => ({
  paneId,
  name: paneId,
  status,
  statusSince,
  cwd,
})

const shell = (paneId: string, cwd: string): Shell => ({ mid: MID, paneId, cwd })

describe('deriveProjects', () => {
  test('a pane belongs to the repository it is in, else to its own directory, whatever is around it', () => {
    const W = '/Users/me/work'
    const repos = { [`${MID}:${W}/isbell/web`]: `${W}/isbell`, [`${MID}:${W}/isbell/`]: `${W}/isbell` }
    const projects = deriveProjects(
      [machine([agent('p1', W), agent('p2', `${W}/isbell/`), agent('p3', `${W}/isbell/web`)])],
      [shell('s1', `${W}/isbell/web`), shell('s2', `${W}/notes/draft`)],
      {},
      repos,
    )
    expect(
      projects.map(p => [p.display, p.sessions.map(s => s.paneId), p.shells.map(s => s.paneId)]),
    ).toEqual([
      ['~/work/notes/draft', [], ['s2']],
      ['~/work/isbell', ['p2', 'p3'], ['s1']],
      ['~/work', ['p1'], []],
    ])
  })

  test('a tab is called by its title, not its role, else how herdr knows it', () => {
    const { name: _, ...unnamed } = agent('w1A:p1', '/srv/a')
    const roled = { ...agent('w3:p1', '/srv/a'), role: 'Euler' }
    const agents = [agent('w2:p1', '/srv/a'), { ...unnamed, kind: 'codex' }, roled, agent('w4:p1', '/srv/a')]
    const titles = { [MID]: { 'w3:p1': 'Fix login', 'w4:p1': 'Fix logout' } }
    const [named, plain, euler, titled] =
      deriveProjects([machine(agents)], [], {}, {}, {}, {}, titles)[0]?.sessions ?? []
    expect([named?.name, named?.herdrName]).toEqual(['w2:p1', 'w2:p1'])
    expect(plain?.name).toBe('codex · 1A')
    expect(plain).not.toHaveProperty('herdrName')
    expect([euler?.name, euler?.role, euler?.title]).toEqual(['Fix login', 'Euler', 'Fix login'])
    expect(titled?.name).toBe('Fix logout')
  })

  test("a pane's role from the books stands in where the gateway gives none, never over its own", () => {
    const agents = [agent('w1:p1', '/srv/a'), { ...agent('w2:p1', '/srv/a'), role: 'Euler' }]
    const fromBooks = { [MID]: { 'w1:p1': 'Gauss', 'w2:p1': 'Noether' } }
    const sessions = deriveProjects([machine(agents)], [], {}, {}, {}, {}, {}, fromBooks)[0]?.sessions ?? []
    expect(sessions.map(s => s.role)).toEqual(['Gauss', 'Euler'])
  })

  test("a session has its agent's label", () => {
    const agents = [{ ...agent('w1:p1', '/srv/a'), label: 'Login bug' }, agent('w2:p1', '/srv/a')]
    const sessions = deriveProjects([machine(agents)], [], {}, {})[0]?.sessions ?? []
    expect(sessions.map(s => s.label)).toEqual(['Login bug', undefined])
  })

  test('a finished session is unread until looked at after it finished', () => {
    const entry = machine([agent('p1', '/srv/a', 'done', 50)])
    expect(deriveProjects([entry], [], {}, {})[0]?.sessions[0]?.unread).toBe(true)
    expect(deriveProjects([entry], [], { [`${MID}/p1`]: 50 }, {})[0]?.sessions[0]?.unread).toBe(false)
  })

  test('where sessions were recorded is a project too, after those with panes, the last active first', () => {
    const recorded = {
      [MID]: {
        '/srv/old': { key: 'srv-old-1', updated: 1 },
        '/srv/b': { key: 'srv-b-1', updated: 5 },
        '/srv/new': { key: 'srv-new-1', updated: 9 },
      },
    }
    const projects = deriveProjects(
      [machine([agent('p1', '/srv/b'), agent('p2', '/srv/z')])],
      [],
      {},
      {},
      recorded,
    )
    expect(projects.map(p => [p.path, p.sessions.length, p.updated])).toEqual([
      ['/srv/b', 1, 5],
      ['/srv/z', 1, undefined],
      ['/srv/new', 0, 9],
      ['/srv/old', 0, 1],
    ])
  })
})

test('needs lists blocked sessions first, then unread ones, newest first', () => {
  const projects = deriveProjects(
    [
      machine([
        agent('done-old', '/srv/a', 'done', 1),
        agent('blocked', '/srv/b', 'blocked', 2),
        agent('done-new', '/srv/c', 'done', 3),
        agent('working', '/srv/d', 'working', 4),
      ]),
    ],
    [],
    {},
    {},
  )
  expect(needs(projects).map(s => s.paneId)).toEqual(['blocked', 'done-new', 'done-old'])
})

test('needs leaves out the sessions on machines that are offline', () => {
  const projects = deriveProjects([machine([agent('blocked', '/srv/b', 'blocked', 2)], false)], [], {}, {})
  expect(needs(projects)).toEqual([])
})

const ids = (lane: { session: { paneId: string } }[]) => lane.map(p => p.session.paneId)

test('the lanes hold who asks, who finished unseen and who works, the longest waiting first', () => {
  const projects = deriveProjects(
    [
      machine([
        agent('asks-late', '/srv/a', 'blocked', 5),
        agent('asks-early', '/srv/b', 'blocked', 2),
        agent('done', '/srv/c', 'done', 3),
        agent('seen', '/srv/c', 'done', 1),
        agent('works', '/srv/d', 'working', 4),
        agent('idle', '/srv/d', 'idle', 6),
        agent('unknown', '/srv/d', 'unknown', 7),
      ]),
    ],
    [{ mid: MID, paneId: 'shell', cwd: '/srv/a' }],
    { [`${MID}/seen`]: 1 },
    {},
  )
  const { asking, finished, running, standing, offline, shells } = lanes(projects)
  expect([ids(asking), ids(finished), ids(running)]).toEqual([
    ['asks-early', 'asks-late'],
    ['done'],
    ['works'],
  ])
  // The rest stand by, the latest first.
  expect(ids(standing)).toEqual(['unknown', 'idle', 'seen'])
  expect(offline).toEqual([])
  expect(shells.map(p => p.shell.paneId)).toEqual(['shell'])
})

test('agents are listed the last opened first, across projects, however they stand', () => {
  const statuses = ['blocked', 'working', 'done', 'idle', 'unknown'] as const
  const orders = statuses.map((_, turn) => {
    const at = (i: number) => statuses[(i + turn) % statuses.length] ?? 'idle'
    const agents = [
      agent('p1', '/srv/b', at(0), 50 - turn),
      agent('p2', '/srv/a', at(1), turn),
      agent('p3', '/srv/b', at(2), 30),
      agent('p4', '/srv/a', at(3), 100 * turn),
    ]
    return ids(openedOrder(deriveProjects([machine(agents)], [], {}, {})))
  })
  expect(orders).toEqual(statuses.map(() => ['p4', 'p3', 'p2', 'p1']))
  expect(openedOrder(deriveProjects([machine([agent('p1', '/srv/a')], false)], [], {}, {}))).toEqual([])
})

test('every agent of an offline machine is offline, whatever it last reported, and its shells are not shown', () => {
  const projects = deriveProjects(
    [machine([agent('works', '/srv/a', 'working', 1), agent('asks', '/srv/b', 'blocked', 2)], false)],
    [{ mid: MID, paneId: 'shell', cwd: '/srv/a' }],
    {},
    {},
  )
  const { asking, running, standing, offline, shells } = lanes(projects)
  expect([asking, running, standing, shells].flat()).toEqual([])
  expect(ids(offline)).toEqual(['asks', 'works'])
})

test('a typed directory is a full path, with ~ as the home its projects show', () => {
  const projects = deriveProjects([machine([agent('p1', '/Users/me/work/isbell')])], [], {}, {})
  expect(judgeDir(projects, MID, '~/work/new-tool/')).toEqual({ kind: 'dir', dir: '/Users/me/work/new-tool' })
  expect(judgeDir(projects, MID, 'work/x').kind).toBe('bad')
  expect(judgeDir(projects, MID, '  ').kind).toBe('none')
})

test('on Windows a typed directory is a full path by its drive, with ~ as the profile', () => {
  const projects = deriveProjects([machine([agent('p1', 'C:/Users/me/work/isbell')])], [], {}, {})
  expect(judgeDir(projects, MID, '~/work/new-tool')).toEqual({
    kind: 'dir',
    dir: 'C:/Users/me/work/new-tool',
  })
  expect(judgeDir(projects, MID, 'c:\\work\\x\\')).toEqual({ kind: 'dir', dir: 'C:/work/x' })
  expect(judgeDir(projects, MID, 'D:/')).toEqual({ kind: 'dir', dir: 'D:/' })
  expect(projects[0]?.display).toBe('~/work/isbell')
})

test('a project key stands in an address as it is, and tells apart projects of one name', () => {
  const keys = [
    projectKey(MID, '/Users/me/work/isbell'),
    projectKey(MID, '/Users/me/old/isbell'),
    projectKey('fedcba9876543210', '/Users/me/work/isbell'),
    projectKey(MID, '/Users/me/work/my app.v2'),
    projectKey(MID, '/'),
    projectKey(MID, '/Users/me/项目'),
  ]
  expect(keys.every(k => /^[A-Za-z\d-]+$/.test(k))).toBe(true)
  expect(new Set(keys).size).toBe(keys.length)
  expect(keys[0]).toMatch(/^isbell-/)
  expect(keys[3]).toMatch(/^my-app-v2-/)
  expect(keys[4]).toMatch(/^[a-z\d]+$/)
})

test('agents are found by their panes in the order asked, but those ended or offline', () => {
  const away = machine([agent('p3', '/srv/c')], false)
  away.state.machine.id = 'm-away'
  const projects = deriveProjects(
    [machine([agent('p1', '/srv/a'), agent('p2', '/srv/b', 'blocked')]), away],
    [],
    {},
    {},
  )
  const keys = [paneKey(MID, 'p2'), paneKey('m-away', 'p3'), paneKey(MID, 'ended'), paneKey(MID, 'p1')]
  expect(placedOf(projects, keys).map(p => p.session.paneId)).toEqual(['p2', 'p1'])
})

describe('a machine that lists its projects', () => {
  const listed = { [MID]: ['/w/b', '/w/a'] }
  const roots = { '/w/old': { key: 'old', updated: 5 } }
  const derive = (agents: Agent[]) => deriveProjects([machine(agents)], [], {}, {}, { [MID]: roots }, listed)

  test('shows them as it lists them, running or not, and no recorded root', () => {
    expect(derive([]).map(p => [p.path, p.configured])).toEqual([
      ['/w/b', true],
      ['/w/a', true],
    ])
  })

  test('holds a session anywhere under a listed directory', () => {
    const [b] = derive([agent('p1', '/w/b/src/deep')])
    expect(b?.sessions.map(s => s.paneId)).toEqual(['p1'])
  })

  test('holds a session under a listed directory inside a repository', () => {
    const projects = deriveProjects(
      [machine([agent('p1', '/w/mono/app/src')])],
      [],
      {},
      { [`${MID}:/w/mono/app/src`]: '/w/mono' },
      {},
      { [MID]: ['/w/mono/app'] },
    )
    expect(projects.map(p => [p.path, p.sessions.length])).toEqual([['/w/mono/app', 1]])
  })

  test('holds a session of a worktree in the listed repository it belongs to', () => {
    const projects = deriveProjects(
      [machine([agent('p1', '/w/b.wt/x')])],
      [],
      {},
      { [`${MID}:/w/b.wt/x`]: '/w/b' },
      {},
      listed,
    )
    expect(projects[0]?.sessions.map(s => s.paneId)).toEqual(['p1'])
  })

  test('leaves a session outside them in a project not listed, after the rest', () => {
    const projects = derive([agent('p1', '/tmp/x')])
    expect(projects.map(p => [p.path, p.configured])).toEqual([
      ['/w/b', true],
      ['/w/a', true],
      ['/tmp/x', false],
    ])
  })
})

test('a machine that lists nothing counts only what runs as configured', () => {
  const projects = deriveProjects(
    [machine([agent('p1', '/w/a')])],
    [],
    {},
    {},
    { [MID]: { '/w/old': { key: 'old', updated: 5 } } },
  )
  expect(projects.map(p => [p.path, p.configured])).toEqual([
    ['/w/a', true],
    ['/w/old', false],
  ])
})

test('files are browsed in what a machine lists, and where agents run besides', () => {
  const projects = deriveProjects(
    [
      machine([
        agent('p1', '/w/app'),
        agent('p2', '/w/loose'),
        { paneId: 'p3', name: 'p3', status: 'idle', statusSince: 1 },
      ]),
    ],
    [shell('s1', '/w/shell')],
    {},
    {},
    {},
    { [MID]: ['/w/app', '/w/idle'] },
  )
  expect(projects.map(p => p.path)).toContain('/w/shell')
  expect(browsable(projects).map(p => [p.path, p.configured])).toEqual([
    ['/w/app', true],
    ['/w/idle', true],
    ['/w/loose', false],
  ])
})
