import { describe, expect, test } from 'vitest'
import type { Placed, Project } from './projects'
import {
  clustered,
  type Member,
  nameOutcome,
  newTask,
  type Placing,
  parseRoles,
  type Roles,
  roleOf,
  rolesByPane,
  teamBlocks,
  teams,
} from './roles'

const book: Roles = {
  roles: [
    { id: 1, name: '达芬奇' },
    { id: 2, name: '麦克斯韦', lead: 1 },
  ],
  sessions: [
    { role: 1, agent: 'claude', id: 'a' },
    { role: 2, agent: 'claude', id: 'b' },
    { role: 2, agent: 'pi', id: 'c' },
  ],
}

describe('parseRoles', () => {
  test('reads what the CLI writes, leaving what the page does not use', () => {
    const text = JSON.stringify({
      version: 1,
      last: 2,
      roles: book.roles,
      sessions: book.sessions.map(s => ({ ...s, dir: '/w', at: 1 })),
    })
    expect(parseRoles(text)?.roles).toEqual(book.roles)
  })

  test.each([
    ['not JSON', '{'],
    ['another version', '{"version":2,"roles":[],"sessions":[]}'],
    ['a role with no name', '{"version":1,"roles":[{"id":1}],"sessions":[]}'],
    ['no sessions', '{"version":1,"roles":[]}'],
  ])('%s is no roles', (_, text) => {
    expect(parseRoles(text)).toBeUndefined()
  })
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

  test('one whose lead runs no agent comes alone', () => {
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
  const project: Project = {
    key: 'mac:/w',
    mid: 'mac',
    machine: 'mac',
    online: true,
    path: '/w',
    display: '/w',
    name: 'w',
    configured: true,
    sessions: [],
    shells: [],
  }
  const at = (paneId: string): Placed => ({
    project,
    session: { mid: 'mac', paneId, name: paneId, status: 'working', statusSince: 0, unread: false },
  })
  const placings = new Map<string, Placing>([
    ['mac/a', { key: 'mac/a', lane: 'running', team: 'mac/a', depth: 0 }],
    ['mac/b', { key: 'mac/b', lane: 'running', team: 'mac/a', depth: 1, under: 'mac/a' }],
    ['mac/c', { key: 'mac/c', lane: 'running', team: 'mac/c', depth: 0 }],
  ])
  const cut = teamBlocks([at('a'), at('b'), at('c')], placings)
  expect(cut.map(b => [b.team, b.lead?.session.paneId, b.members.map(m => m.session.paneId)])).toEqual([
    ['mac/a', 'a', ['b']],
    ['mac/c', 'c', []],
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

test('each running agent that took a role has it, by machine and pane; one without a book has none', () => {
  const runs = {
    mac: { 'w1:p1': { agent: 'claude', id: 'a' }, 'w2:p1': { agent: 'claude', id: 'z' } },
    mini: { 'w1:p1': { agent: 'pi', id: 'c' } },
  }
  expect(rolesByPane({ mac: book }, runs)).toEqual({ mac: { 'w1:p1': { name: '达芬奇' } } })
})

describe('nameOutcome', () => {
  // 达芬奇 is alone in its session a; 麦克斯韦 has two, b and c.
  const fresh = { agent: 'codex', id: 'new' }
  const a = { agent: 'claude', id: 'a' }
  const b = { agent: 'claude', id: 'b' }

  test.each([
    ['blank', ' '],
    ['two lines', 'Ada\nLovelace'],
    ['a space around it', ' Ada'],
    ['a number', '42'],
    ['over 64 bytes', '名'.repeat(22)],
  ])('%s is no name', (_, name) => {
    expect(nameOutcome(book, fresh, name, {})).toEqual({ kind: 'format' })
  })

  test('64 bytes is a name', () => {
    expect(nameOutcome(book, fresh, 'a'.repeat(64), {})).toEqual({ kind: 'new' })
  })

  test('a name no role has is a new role; one with no book too', () => {
    expect(nameOutcome(book, fresh, 'Ada', {})).toEqual({ kind: 'new' })
    expect(nameOutcome(undefined, fresh, 'Ada', {})).toEqual({ kind: 'new' })
  })

  test('its own role is the same', () => {
    expect(nameOutcome(book, b, '麦克斯韦', {})).toEqual({ kind: 'same' })
  })

  test('a role another agent runs is taken; one none runs is carried on, with its sessions', () => {
    expect(nameOutcome(book, fresh, '麦克斯韦', { 'w3:p1': { agent: 'pi', id: 'c' } })).toEqual({
      kind: 'taken',
      name: '麦克斯韦',
      pane: 'w3:p1',
    })
    expect(nameOutcome(book, fresh, '麦克斯韦', { 'w3:p1': { agent: 'pi', id: 'x' } })).toEqual({
      kind: 'join',
      name: '麦克斯韦',
      count: 2,
    })
  })

  test('carrying a role on leaves its own, which goes when its session was alone in it', () => {
    expect(nameOutcome(book, a, '麦克斯韦', {})).toEqual({
      kind: 'join',
      name: '麦克斯韦',
      count: 2,
      leaves: { name: '达芬奇', goes: true },
    })
    expect(nameOutcome(book, b, '达芬奇', {})).toEqual({
      kind: 'join',
      name: '达芬奇',
      count: 1,
      leaves: { name: '麦克斯韦', goes: false },
    })
  })

  test('a new name renames a role its session is alone in, and leaves one it is not', () => {
    expect(nameOutcome(book, a, 'Ada', {})).toEqual({ kind: 'rename', from: '达芬奇' })
    expect(nameOutcome(book, b, 'Ada', {})).toEqual({ kind: 'move', from: '麦克斯韦' })
  })

  test('case does not tell names apart', () => {
    const named: Roles = { roles: [{ id: 1, name: 'Ada' }], sessions: [] }
    expect(nameOutcome(named, fresh, 'ada', {})).toEqual({ kind: 'join', name: 'Ada', count: 0 })
  })
})
