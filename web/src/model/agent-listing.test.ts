import { describe, expect, test } from 'vitest'
import { agentListing, asksIn, offlineRoles, rosterOf, sightOf } from './agent-listing'
import type { Placed, Project, Session } from './projects'
import { type Away, LANES, type Lane, type RoleOf } from './roles'
import type { SessionLine } from './sessions'
import type { AgentStatus } from './state'

const ROLES: Readonly<Record<string, RoleOf>> = {
  ada: { name: 'Ada' },
  bob: { name: 'Bob', lead: 'Ada' },
  cy: { name: 'Cy', lead: 'Bob' },
  gil: { name: 'Gil' },
  fay: { name: 'Fay', lead: 'Gil' },
  // Her lead runs nowhere.
  eve: { name: 'Eve', lead: 'Zed' },
}
/** By pane: `ada2` runs Ada's role as `ada` does. */
const roleFor = ({ session }: Placed) => ROLES[session.paneId.replace(/\d$/, '')]

type Stand = Partial<Pick<Session, 'status' | 'unread' | 'statusSince'>>

const project = (
  mid: string,
  path: string,
  panes: [paneId: string, nth: number][],
  at: Record<string, Stand>,
) => ({
  key: `${mid}${path}`,
  mid,
  machine: mid,
  online: true,
  path,
  display: path,
  name: path.slice(1),
  configured: true,
  shells: [],
  sessions: panes.map(
    ([paneId, nth]): Session => ({
      mid,
      paneId,
      name: paneId,
      kind: 'claude',
      status: 'idle',
      statusSince: 0,
      unread: false,
      nth,
      ...at[paneId],
    }),
  ),
})

const MINI = { mid: 'mini', name: 'Mini' }
const MAC = { mid: 'mac', name: 'Mac' }

/** Two machines; herdr's order runs across the projects of the Mac. */
const space = (at: Record<string, Stand> = {}): Project[] => [
  project(
    'mac',
    '/a',
    [
      ['cy', 0],
      ['ada', 3],
      ['x', 4],
      ['gil', 6],
    ],
    at,
  ),
  project(
    'mac',
    '/b',
    [
      ['fay', 1],
      ['eve', 2],
      ['bob', 5],
    ],
    at,
  ),
  project('mini', '/a', [['m1', 0]], at),
]
const ALL: Parameters<typeof agentListing>[2] = { shows: () => true, folds: [] }
const listed = (projects: Project[], options = ALL, online = [MAC, MINI]) =>
  agentListing(rosterOf(projects, roleFor), online, options)
const short = (keys: string[] = []) => keys.map(key => key.split('/')[1])
const macOf = (listing: ReturnType<typeof listed>) => listing.machines.find(m => m.mid === 'mac')

const PANES = ['cy', 'ada', 'x', 'gil', 'fay', 'eve', 'bob', 'm1']
/** Each agent however it may stand, `n` times over, the same each run. */
function* stands(n: number) {
  const statuses: AgentStatus[] = ['blocked', 'working', 'done', 'idle', 'unknown']
  let seed = 7
  const upTo = (most: number) => {
    seed = (seed * 48271) % 2147483647
    return seed % most
  }
  for (let i = 0; i < n; i++)
    yield Object.fromEntries(
      PANES.map((p): [string, Stand] => [
        p,
        { status: statuses[upTo(5)] ?? 'idle', unread: !!upTo(2), statusSince: upTo(1000) },
      ]),
    )
}

describe('agentListing', () => {
  test('each machine has its agents, the last opened first, each team where its lead is', () => {
    const { named, machines } = listed(space())
    expect(named).toBe(true)
    expect(machines.map(m => m.name)).toEqual(['Mac', 'Mini'])
    expect(short(machines[0]?.keys)).toEqual(['gil', 'fay', 'x', 'ada', 'bob', 'cy', 'eve'])
    expect(machines[0]?.blocks.map(b => [short([b.lead ?? ''])[0], short(b.members)])).toEqual([
      ['gil', ['fay']],
      ['x', []],
      ['ada', ['bob', 'cy']],
      ['eve', []],
    ])
  })

  test('nothing they do moves an agent or parts a team', () => {
    const still = listed(space()).machines.map(m => m.keys)
    for (const at of stands(500)) {
      const { machines } = listed(space(at))
      expect(machines.map(m => m.keys)).toEqual(still)
      for (const { blocks } of machines) expect(new Set(blocks.map(b => b.team)).size).toBe(blocks.length)
    }
  })

  test('a role two agents run keeps its place, whichever of them is shown', () => {
    const twice = (at: Record<string, Stand>) =>
      short(
        listed([
          project(
            'mac',
            '/a',
            [
              ['ada1', 0],
              ['x', 1],
              ['ada2', 2],
            ],
            at,
          ),
        ]).machines[0]?.keys,
      )
    expect(twice({ ada1: { status: 'blocked' } })).toEqual(['ada1', 'x'])
    expect(twice({ ada2: { status: 'blocked' } })).toEqual(['ada2', 'x'])
    // Of two that finished, the one that did last.
    const done = (statusSince: number): Stand => ({ status: 'done', unread: true, statusSince })
    expect(twice({ ada1: done(1), ada2: done(2) })).toEqual(['ada2', 'x'])
    expect(twice({ ada1: done(2), ada2: done(1) })).toEqual(['ada1', 'x'])
  })

  test('a filter lists those in its lane, in their places, with or without their lead', () => {
    const at = { cy: { status: 'blocked' as const }, x: { status: 'working' as const } }
    const shows = (lane: Lane) => lane === 'asking'
    const { machines } = listed(space(at), { shows, folds: [] })
    expect(machines.map(m => [m.name, short(m.keys)])).toEqual([['Mac', ['cy']]])
    expect(machines[0]?.blocks.map(b => [b.lead, short(b.members)])).toEqual([[undefined, ['cy']]])
  })

  test('each agent is listed by one filter, the one of its own lane', () => {
    for (const at of stands(200)) {
      const roster = rosterOf(space(at), roleFor)
      const keys = LANES.map(lane =>
        agentListing(roster, [MAC, MINI], { shows: l => l === lane, folds: [] }).machines.flatMap(
          m => m.keys,
        ),
      )
      expect(keys.map(k => k.length)).toEqual(
        LANES.map(lane => roster.members.filter(m => m.lane === lane).length),
      )
      expect(new Set(keys.flat()).size).toBe(PANES.length)
    }
  })

  test('machines and teams fold; one machine alone has no name, and no fold', () => {
    const folds = ['machine:mac', 'team:mac:ada']
    const both = macOf(listed(space(), { ...ALL, folds }))
    expect(both?.shut).toBe(true)
    expect(both?.blocks.map(b => b.shut)).toEqual([false, false, true, false])
    const alone = listed(space().slice(0, 2), { ...ALL, folds }, [MAC])
    expect(alone.named).toBe(false)
    expect(alone.machines[0]?.shut).toBe(false)
  })
})

describe('asksIn', () => {
  const at = Object.fromEntries(['ada', 'cy', 'x', 'm1'].map(p => [p, { status: 'blocked' as const }]))
  const asks = (key: string) => ['ada', 'cy', 'x', 'm1'].includes(key.split('/')[1] ?? '')
  const found = (folds: string[]) =>
    asksIn(listed(space(at), { ...ALL, folds }), asks).map(a => [short([a.key])[0], a.folds])

  test('those that ask, in the order of the list', () => {
    expect(found([])).toEqual([
      ['x', []],
      ['ada', []],
      ['cy', []],
      ['m1', []],
    ])
  })

  test('each with the folds it is in: a folded team still shows its lead', () => {
    expect(found(['team:mac:ada'])).toEqual([
      ['x', []],
      ['ada', []],
      ['cy', ['team:mac:ada']],
      ['m1', []],
    ])
    expect(found(['machine:mac', 'team:mac:ada'])).toEqual([
      ['x', ['machine:mac']],
      ['ada', ['machine:mac']],
      ['cy', ['machine:mac', 'team:mac:ada']],
      ['m1', []],
    ])
  })
})

test('a row is in sight, past an end of its list, or folded away', () => {
  const list = { top: 100, bottom: 500 }
  expect(sightOf({ top: 100, bottom: 144 }, list)).toBe('shown')
  expect(sightOf({ top: 96, bottom: 140 }, list)).toBe('shown')
  expect(sightOf({ top: 95, bottom: 139 }, list)).toBe('above')
  expect(sightOf({ top: 460, bottom: 504 }, list)).toBe('shown')
  expect(sightOf({ top: 461, bottom: 505 }, list)).toBe('below')
  expect(sightOf(undefined, list)).toBe('folded')
})

describe('offlineRoles', () => {
  const projects: Project[] = [
    { ...project('mac', '/Users/u/work/Isbell', [], {}), name: 'Isbell' },
    { ...project('mini', '/Users/u/work/brain2', [], {}), name: 'brain2' },
  ]
  const machines = [
    { mid: 'mac', name: 'Mac', online: true },
    { mid: 'mini', name: 'Mini', online: true },
  ]
  const away: Away[] = [
    {
      key: 'away\nmac\nempty',
      machine: 'mac',
      role: { name: 'Empty' },
    },
    {
      key: 'away\nmac\nvermeer',
      machine: 'mac',
      role: { name: '维米尔', lead: '莫奈' },
      last: { role: 1, agent: 'claude', id: 's1', dir: '/Users/u/work/Isbell', at: 1000 },
    },
    {
      key: 'away\nmac\ndavinci',
      machine: 'mac',
      role: { name: '达芬奇', lead: '莫奈' },
      last: { role: 2, agent: 'claude', id: 's2', dir: '/Users/u/work/Isbell.worktrees/feat', at: 2000 },
    },
    {
      key: 'away\nmini\ngauss',
      machine: 'mini',
      role: { name: 'Gauss' },
      last: { role: 3, agent: 'pi', id: 's3', dir: '/Users/u/work/brain2', at: 1500 },
    },
  ]

  test('filters out roles without a session or project, sorts newest first, and prefers lookup updated time', () => {
    const line: SessionLine = {
      agent: 'claude',
      id: 's1',
      cwd: '/Users/u/work/Isbell',
      first: 'hi',
      started: 1000,
      updated: 3000,
    }
    const list = offlineRoles(away, projects, machines, (mid, agent, id) =>
      mid === 'mac' && agent === 'claude' && id === 's1' ? line : undefined,
    )
    expect(list.map(r => [r.role.name, r.project.name, r.machine, r.at])).toEqual([
      ['维米尔', 'Isbell', 'Mac', 3000],
      ['Gauss', 'brain2', 'Mini', 1500],
    ])
    expect(list[0]?.project.key).toBe('mac/Users/u/work/Isbell')
  })

  test('normalizes Windows paths and trailing slashes, and never moves MonthLine time backwards', () => {
    const winProject: Project = {
      ...project('mac', 'C:/Users/me/work/Isbell', [], {}),
      name: 'Isbell',
    }
    const monthLine: SessionLine = {
      agent: 'claude',
      id: 's-win',
      cwd: 'C:/Users/me/work/Isbell',
      first: 'hi',
      started: 500,
    }
    const winAway: Away[] = [
      {
        key: 'away\nmac\nwin',
        machine: 'mac',
        role: { name: 'WinRole' },
        last: { role: 1, agent: 'claude', id: 's-win', dir: 'c:\\Users\\me\\work\\Isbell\\', at: 2000 },
      },
      {
        key: 'away\nmac\ntrail',
        machine: 'mac',
        role: { name: 'TrailRole' },
        last: { role: 2, agent: 'pi', id: 's-tr', dir: '/Users/u/work/other/', at: 1500 },
      },
    ]
    const list = offlineRoles(winAway, [winProject], machines, (mid, agent, id) =>
      mid === 'mac' && agent === 'claude' && id === 's-win' ? monthLine : undefined,
    )
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({
      at: 2000,
      last: { dir: 'C:/Users/me/work/Isbell' },
      project: { name: 'Isbell', path: 'C:/Users/me/work/Isbell' },
    })
  })
})
