import { describe, expect, test } from 'vitest'
import {
  awayRoles,
  bookRoles,
  LANES,
  listOrder,
  type Member,
  newTask,
  oneEach,
  openedKeys,
  type Placing,
  parseRoles,
  type Roles,
  roleKey,
  roleNamed,
  roleOf,
  squadsOf,
  teamBlocks,
  teams,
} from './roles'
import type { MachineEntry } from './space'

const book: Roles = {
  roles: [
    { id: 1, name: '达芬奇' },
    { id: 2, name: '麦克斯韦', lead: 1 },
  ],
  sessions: [
    { role: 1, agent: 'claude', id: 'a', dir: '/w', at: 1 },
    { role: 2, agent: 'claude', id: 'b', dir: '/w', at: 3 },
    { role: 2, agent: 'pi', id: 'c', dir: '/w/app', at: 2 },
  ],
}

describe('parseRoles', () => {
  test('reads what the CLI writes, leaving what the page does not use', () => {
    const text = JSON.stringify({
      version: 1,
      last: 2,
      roles: book.roles,
      sessions: book.sessions.map(s => ({ ...s, home: '/h' })),
    })
    expect(parseRoles(text)).toMatchObject(book)
  })

  test.each([
    ['not JSON', '{'],
    ['another version', '{"version":2,"roles":[],"sessions":[]}'],
    ['a role with no name', '{"version":1,"roles":[{"id":1}],"sessions":[]}'],
    ['no sessions', '{"version":1,"roles":[]}'],
    [
      'a session not saying where it ran',
      '{"version":1,"roles":[],"sessions":[{"role":1,"agent":"pi","id":"c","at":1}]}',
    ],
  ])('%s is no roles', (_, text) => {
    expect(parseRoles(text)).toBeUndefined()
  })
})

test('the roles no agent runs, each with the session that took it last', () => {
  expect(awayRoles('mac', book, new Set([roleKey('mac', '达芬奇')]))).toEqual([
    {
      key: `away\n${roleKey('mac', '麦克斯韦')}`,
      machine: 'mac',
      role: { name: '麦克斯韦', lead: '达芬奇' },
      last: book.sessions[1],
    },
  ])
})

test('one member for each role, the first, as the most urgent; those with no role all stay', () => {
  const kept = oneEach([
    { key: 'a', machine: 'mac', lane: 'asking', role: { name: 'Ada' } },
    { key: 'x', machine: 'mac', lane: 'running' },
    { key: 'b', machine: 'mac', lane: 'standing', role: { name: 'ada' } },
    { key: 'y', machine: 'mac', lane: 'standing' },
    { key: 'c', machine: 'mini', lane: 'standing', role: { name: 'Ada' } },
  ])
  expect(kept.map(m => m.key)).toEqual(['a', 'x', 'y', 'c'])
})

test('a role two agents run keeps its place, whichever of them is the most urgent', () => {
  const at = (key: string, lane: Member['lane'], name?: string): Member => ({
    key,
    machine: 'mac',
    lane,
    ...(name ? { role: { name } } : {}),
  })
  const opened = [at('p9', 'standing', 'Ada'), at('x', 'running'), at('p1', 'running', 'ada')]
  expect(openedKeys(opened, [at('p1', 'running', 'ada'), at('x', 'running')])).toEqual(['p1', 'x'])
  expect(openedKeys(opened, [at('p9', 'asking', 'Ada'), at('x', 'running')])).toEqual(['p9', 'x'])
})

test('a session has the role it took, with its lead by name', () => {
  expect(roleOf(book, { agent: 'pi', id: 'c' })).toEqual({ name: '麦克斯韦', lead: '达芬奇' })
  expect(roleOf(book, { agent: 'claude', id: 'a' })).toEqual({ name: '达芬奇' })
  expect(roleOf(book, { agent: 'codex', id: 'a' })).toBeUndefined()
})

describe('teams', () => {
  const m = (key: string, lane: Member['lane'], name?: string, lead?: string, machine = 'mac'): Member => ({
    key,
    machine,
    lane,
    ...(name ? { role: lead ? { name, lead } : { name } } : {}),
  })
  const byKey = (members: Member[]) => Object.fromEntries(teams(members).map(p => [p.key, p]))

  test('a lead and those reporting to it make a team, the lead on top', () => {
    const placed = byKey([
      m('lead', 'standing', 'Ada'),
      m('asks', 'asking', 'Bob', 'Ada'),
      m('works', 'running', 'Cy', 'Ada'),
      m('alone', 'running'),
    ])
    expect(placed.lead).toEqual({ key: 'lead', team: 'lead', depth: 0 })
    expect(placed.asks).toEqual({ key: 'asks', team: 'lead', depth: 1, under: 'lead' })
    expect(placed.works).toEqual({ key: 'works', team: 'lead', depth: 1, under: 'lead' })
    expect(placed.alone).toEqual({ key: 'alone', team: 'alone', depth: 0 })
  })

  test('one level is set in: one led by a member comes in the team, after its own lead', () => {
    const placed = byKey([
      m('a', 'running', 'Ada'),
      m('b', 'running', 'Bob', 'ada'),
      m('c', 'asking', 'Cy', 'Bob'),
    ])
    expect(placed.c).toEqual({ key: 'c', team: 'a', depth: 1, under: 'b', squad: 'b' })
    expect(placed.b).toEqual({ key: 'b', team: 'a', depth: 1, under: 'a' })
  })

  test('one whose lead is not listed comes alone', () => {
    expect(byKey([m('b', 'running', 'Bob', 'Ada')]).b).toEqual({
      key: 'b',
      team: 'b',
      depth: 0,
    })
  })

  test("a role is one machine's: the same names on another make a team of their own", () => {
    const placed = byKey([
      m('a1', 'running', 'Ada', undefined, 'mini'),
      m('b1', 'running', 'Bob', 'Ada', 'mini'),
      m('b2', 'asking', 'Bob', 'Ada', 'pro'),
    ])
    expect(placed.b1).toEqual({ key: 'b1', team: 'a1', depth: 1, under: 'a1' })
    expect(placed.b2).toEqual({ key: 'b2', team: 'b2', depth: 0 })
  })
})

describe('squads', () => {
  const m = (key: string, lead?: string): Member => ({
    key,
    machine: 'mac',
    lane: 'standing',
    role: lead ? { name: key, lead } : { name: key },
  })
  // Ada leads Bob and Eve; Bob leads Cy and Fay, and Cy leads Dan.
  const all = [m('ada'), m('bob', 'ada'), m('cy', 'bob'), m('dan', 'cy'), m('fay', 'bob'), m('eve', 'ada')]
  const placings = new Map(teams(all).map(p => [p.key, p]))

  test('one right under the lead is with those below it, however far', () => {
    expect(squadsOf(['bob', 'cy', 'dan', 'fay', 'eve'], placings)).toEqual([
      ['bob', 'cy', 'dan', 'fay'],
      ['eve'],
    ])
  })

  test('without that one listed, each below it is alone, whoever is above them', () => {
    expect(squadsOf(['cy', 'dan', 'fay', 'eve'], placings)).toEqual([['cy'], ['dan'], ['fay'], ['eve']])
    expect(squadsOf(['eve', 'cy'], placings)).toEqual([['eve'], ['cy']])
  })

  test('leads that go round end', () => {
    const round = teams([m('a', 'b'), m('b', 'c'), m('c', 'a')])
    expect(round.map(p => [p.key, p.team, p.squad])).toEqual([
      ['a', 'c', 'b'],
      ['b', 'a', 'c'],
      ['c', 'b', 'a'],
    ])
  })
})

test('a list is cut where its teams change, each with its lead and the others in it', () => {
  const placings = new Map<string, Placing>([
    ['a', { key: 'a', team: 'a', depth: 0 }],
    ['b', { key: 'b', team: 'a', depth: 1, under: 'a' }],
    ['c', { key: 'c', team: 'c', depth: 0 }],
  ])
  expect(teamBlocks(['a', 'b', 'c'], k => k, placings)).toEqual([
    { team: 'a', lead: 'a', members: ['b'] },
    { team: 'c', lead: 'c', members: [] },
  ])
})

describe('listOrder', () => {
  const m = (key: string, lane: Member['lane'], name?: string, lead?: string): Member => ({
    key,
    machine: 'mac',
    lane,
    ...(name ? { role: lead ? { name, lead } : { name } } : {}),
  })

  const placingsOf = (members: Member[]) => new Map(teams(members).map(p => [p.key, p]))
  // Ada leads Bob, who leads Cy; Gil leads Fay; Dan and an agent with no role are alone.
  const keys = ['cy', 'dan', 'fay', 'ada', 'x', 'bob', 'gil']
  const listed = (laneAt: (i: number) => Member['lane']) => [
    m('cy', laneAt(0), 'Cy', 'Bob'),
    m('dan', laneAt(1), 'Dan'),
    m('fay', laneAt(2), 'Fay', 'Gil'),
    m('ada', laneAt(3), 'Ada'),
    m('x', laneAt(4)),
    m('bob', laneAt(5), 'Bob', 'Ada'),
    m('gil', laneAt(6), 'Gil'),
  ]

  test('teams go where their lead is, each one after its own lead', () => {
    const placings = placingsOf(listed(() => 'standing'))
    expect(listOrder(keys, placings)).toEqual(['dan', 'ada', 'bob', 'cy', 'x', 'gil', 'fay'])
    expect(teamBlocks(listOrder(keys, placings), k => k, placings)).toEqual([
      { team: 'dan', lead: 'dan', members: [] },
      { team: 'ada', lead: 'ada', members: ['bob', 'cy'] },
      { team: 'x', lead: 'x', members: [] },
      { team: 'gil', lead: 'gil', members: ['fay'] },
    ])
    // Cy reports to Bob, not to the team's lead: its row says so.
    expect(placings.get('cy')).toMatchObject({ team: 'ada', under: 'bob' })
  })

  test('how they stand moves none of them', () => {
    const still = listOrder(keys, placingsOf(listed(() => 'standing')))
    for (const turn of LANES.keys()) {
      const members = listed(i => LANES[(i + turn) % LANES.length] ?? 'standing')
      expect(listOrder(keys, placingsOf(members))).toEqual(still)
    }
  })

  test('leads that go round are listed still, each once', () => {
    const placings = placingsOf([
      m('a', 'running', 'Ada', 'Bob'),
      m('b', 'running', 'Bob', 'Ada'),
      m('c', 'asking'),
    ])
    expect(listOrder(['a', 'b', 'c'], placings).sort()).toEqual(['a', 'b', 'c'])
  })
})

describe('newTask', () => {
  test('omits skill directive when no skills are selected', () => {
    expect(newTask('  Fix login  ')).toBe(
      'New task: Fix login\n\nTake it as isbell-tools says under "Take work from the user".',
    )
    expect(newTask('Fix login', [])).toBe(
      'New task: Fix login\n\nTake it as isbell-tools says under "Take work from the user".',
    )
  })

  test('appends singular and plural skill directives before the isbell-tools tail', () => {
    expect(newTask('Fix login', ['defect-fix'])).toBe(
      'New task: Fix login\n\nUse skill: defect-fix.\n\nTake it as isbell-tools says under "Take work from the user".',
    )
    expect(newTask('Review PR', ['bcd-review', 'defect-fix'])).toBe(
      'New task: Review PR\n\nUse skills: bcd-review, defect-fix.\n\nTake it as isbell-tools says under "Take work from the user".',
    )
  })
})

test("an agent's role is the name its pane shows, with its lead from the book", () => {
  expect(roleNamed(book, '麦克斯韦')).toEqual({ name: '麦克斯韦', lead: '达芬奇' })
  expect(roleNamed(book, 'Ada')).toEqual({ name: 'Ada' })
  expect(roleNamed(undefined, '麦克斯韦')).toEqual({ name: '麦克斯韦' })
})

describe('bookRoles', () => {
  const entry = (id: string, methods: string[]): MachineEntry => ({
    online: true,
    state: {
      machine: { id, name: id, hostname: id, os: 'macos', version: '0.16.1' },
      boot: 1,
      rev: 1,
      herdr: { status: 'ready' },
      caps: { methods, agentKinds: [] },
      agents: [],
    },
  })
  const runs = {
    old: { 'w1:p1': { agent: 'claude', id: 'b' }, 'w1:p2': { agent: 'claude', id: 'z' } },
    new: { 'w1:p1': { agent: 'claude', id: 'b' } },
  }
  const books = { old: book, new: book }

  test("tells the role of each pane's session from the book, where the gateway gives none", () => {
    const roles = bookRoles([entry('old', []), entry('new', ['pane.rename'])], runs, books)
    expect(roles).toEqual({ old: { 'w1:p1': '麦克斯韦' } })
  })

  test('tells none without the book', () => {
    expect(bookRoles([entry('old', [])], runs, {})).toEqual({})
  })
})
