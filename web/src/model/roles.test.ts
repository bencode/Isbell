import { describe, expect, test } from 'vitest'
import {
  awayRoles,
  clustered,
  type Member,
  nameOutcome,
  newTask,
  oneEach,
  type Placing,
  parseRoles,
  type Roles,
  roleKey,
  roleNamed,
  roleOf,
  teamBlocks,
  teams,
} from './roles'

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

  test('a lead and those reporting to it go under the most urgent lane of them, the lead on top', () => {
    const placed = byKey([
      m('lead', 'standing', 'Ada'),
      m('asks', 'asking', 'Bob', 'Ada'),
      m('works', 'running', 'Cy', 'Ada'),
      m('alone', 'running'),
    ])
    expect(placed.lead).toEqual({ key: 'lead', lane: 'asking', team: 'lead', depth: 0 })
    expect(placed.asks).toEqual({ key: 'asks', lane: 'asking', team: 'lead', depth: 1, under: 'lead' })
    expect(placed.works).toEqual({ key: 'works', lane: 'asking', team: 'lead', depth: 1, under: 'lead' })
    expect(placed.alone).toEqual({ key: 'alone', lane: 'running', team: 'alone', depth: 0 })
  })

  test('one level is set in: one led by a member comes in the team, after its own lead', () => {
    const placed = byKey([
      m('a', 'running', 'Ada'),
      m('b', 'running', 'Bob', 'ada'),
      m('c', 'asking', 'Cy', 'Bob'),
    ])
    expect(placed.c).toEqual({ key: 'c', lane: 'asking', team: 'a', depth: 1, under: 'b' })
    expect(placed.b).toEqual({ key: 'b', lane: 'asking', team: 'a', depth: 1, under: 'a' })
  })

  test('a lead no agent runs still leads: its team goes by the most urgent of the others', () => {
    const placed = byKey([
      m('b', 'running', 'Bob', 'Ada'),
      m('c', 'away', 'Cy', 'Ada'),
      m('a', 'away', 'Ada'),
    ])
    expect(placed.a).toEqual({ key: 'a', lane: 'running', team: 'a', depth: 0 })
    expect(placed.c).toEqual({ key: 'c', lane: 'running', team: 'a', depth: 1, under: 'a' })
  })

  test('one whose lead is not listed comes alone', () => {
    expect(byKey([m('b', 'running', 'Bob', 'Ada')]).b).toEqual({
      key: 'b',
      lane: 'running',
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
    expect(placed.b1).toEqual({ key: 'b1', lane: 'running', team: 'a1', depth: 1, under: 'a1' })
    expect(placed.b2).toEqual({ key: 'b2', lane: 'asking', team: 'b2', depth: 0 })
    expect(placed.a1?.lane).toBe('running')
  })

  test('the lead comes first wherever its team was, each one after the one it reports to', () => {
    const placings = new Map<string, Placing>(
      teams([
        m('x', 'asking'),
        m('c', 'asking', 'Cy', 'Bob'),
        m('d', 'asking', 'Di', 'Ada'),
        m('b', 'running', 'Bob', 'Ada'),
        m('a', 'standing', 'Ada'),
      ]).map(p => [p.key, p]),
    )
    expect(clustered(['x', 'c', 'd', 'b', 'a'], placings)).toEqual(['x', 'a', 'd', 'b', 'c'])
  })
})

test('a list is cut where its teams change, each with its lead and the others in it', () => {
  const placings = new Map<string, Placing>([
    ['a', { key: 'a', lane: 'running', team: 'a', depth: 0 }],
    ['b', { key: 'b', lane: 'running', team: 'a', depth: 1, under: 'a' }],
    ['c', { key: 'c', lane: 'running', team: 'c', depth: 0 }],
  ])
  expect(teamBlocks(['a', 'b', 'c'], k => k, placings)).toEqual([
    { team: 'a', lead: 'a', members: ['b'] },
    { team: 'c', lead: 'c', members: [] },
  ])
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

describe('nameOutcome', () => {
  test.each([
    ['blank', ' '],
    ['two lines', 'Ada\nLovelace'],
    ['a space around it', ' Ada'],
    ['a number', '42'],
    ['over 64 bytes', '名'.repeat(22)],
  ])('%s is no name', (_, name) => {
    expect(nameOutcome(book, undefined, name, {})).toEqual({ kind: 'format' })
  })

  test('64 bytes is a name', () => {
    expect(nameOutcome(book, undefined, 'a'.repeat(64), {})).toEqual({ kind: 'new' })
  })

  test('a name no role has is a new role; one with no book too', () => {
    expect(nameOutcome(book, undefined, 'Ada', {})).toEqual({ kind: 'new' })
    expect(nameOutcome(undefined, undefined, 'Ada', {})).toEqual({ kind: 'new' })
  })

  test('its own role is the same, in any case', () => {
    expect(nameOutcome(book, '麦克斯韦', '麦克斯韦', {})).toEqual({ kind: 'same' })
    expect(nameOutcome(book, 'Ada', 'ada', {})).toEqual({ kind: 'same' })
  })

  test('a role another agent runs is taken; one of the book none runs is carried on, with its lead', () => {
    expect(nameOutcome(book, undefined, '麦克斯韦', { 'w3:p1': '麦克斯韦' })).toEqual({
      kind: 'taken',
      name: '麦克斯韦',
      pane: 'w3:p1',
    })
    expect(nameOutcome(book, undefined, '麦克斯韦', { 'w3:p1': 'Ada' })).toEqual({
      kind: 'join',
      name: '麦克斯韦',
      count: 2,
      lead: '达芬奇',
    })
  })

  test('carrying a role on leaves its own, which goes when its session was alone in it', () => {
    expect(nameOutcome(book, '麦克斯韦', '达芬奇', {})).toEqual({
      kind: 'join',
      name: '达芬奇',
      count: 1,
      leaves: { name: '麦克斯韦', goes: false },
    })
    expect(nameOutcome(book, '达芬奇', '麦克斯韦', {})).toEqual({
      kind: 'join',
      name: '麦克斯韦',
      count: 2,
      lead: '达芬奇',
      leaves: { name: '达芬奇', goes: true },
    })
  })

  test('a new name renames a role its session is alone in, and leaves one it is not', () => {
    expect(nameOutcome(book, '达芬奇', 'Ada', {})).toEqual({ kind: 'rename', from: '达芬奇' })
    expect(nameOutcome(book, '麦克斯韦', 'Ada', {})).toEqual({ kind: 'move', from: '麦克斯韦' })
  })

  test('case does not tell names apart', () => {
    const named: Roles = { roles: [{ id: 1, name: 'Ada' }], sessions: [] }
    expect(nameOutcome(named, undefined, 'ada', {})).toEqual({ kind: 'join', name: 'Ada', count: 0 })
    expect(nameOutcome(named, undefined, 'ada', { 'w1:p1': 'ADA' })).toMatchObject({ kind: 'taken' })
  })
})
