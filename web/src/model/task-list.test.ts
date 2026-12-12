import { describe, expect, test } from 'vitest'
import type { Goal, Goals, Task } from './goals'
import {
  ARCHIVED_CHIPS,
  CHIPS,
  chipCounts,
  groupRows,
  matches,
  ownerOrder,
  type Row,
  sortRows,
} from './task-list'

const goal = (id: number, extra: Partial<Goal> = {}): Goal => ({
  id,
  title: `G${id}`,
  outcome: 'done',
  state: 'open',
  createdAt: 1,
  ...extra,
})
const task = (id: number, extra: Partial<Task> = {}): Task => ({
  id,
  goal: 1,
  title: `Task ${id}`,
  state: 'todo',
  createdAt: 1,
  sessions: [],
  choices: [],
  detailed: true,
  ...extra,
})
const row = (id: number, extra: Partial<Task> = {}, mid = 'a'): Row => ({ mid, task: task(id, extra) })
const ids = (rows: Row[]) => rows.map(r => r.task.id)

describe('matches', () => {
  const rows = [
    row(1, { state: 'backlog' }),
    row(2, { state: 'todo', owner: '@user' }),
    row(3, { state: 'doing', owner: 'Ada' }),
    row(4, { state: 'review', owner: '@user' }),
    row(5, { state: 'done', owner: '@user' }),
    row(6, { state: 'dropped' }, 'b'),
  ]
  test.each([
    ['all', [1, 2, 3, 4, 5, 6]],
    ['mine', [2, 4]],
    ['backlog', [1]],
    ['todo', [2]],
    ['doing', [3]],
    ['review', [4]],
    ['ended', [5, 6]],
  ] as const)('the %s chip', (chip, want) => {
    expect(ids(rows.filter(r => matches({ chip }, r)))).toEqual(want)
  })

  test('words find a title or a number', () => {
    const r = row(21, { title: 'Task Pane redesign' })
    for (const needle of ['T21', 't21', '21', ' pane ', 'REDESIGN'])
      expect(matches({ chip: 'all', needle }, r)).toBe(true)
    expect(matches({ chip: 'all', needle: '2' }, r)).toBe(false)
  })

  test('owner and machine narrow together', () => {
    expect(ids(rows.filter(r => matches({ chip: 'all', owner: '@user', mid: 'a' }, r)))).toEqual([2, 4, 5])
    expect(ids(rows.filter(r => matches({ chip: 'all', mid: 'b' }, r)))).toEqual([6])
  })

  test('chip counts under the rest of the filter', () => {
    const counts = chipCounts(rows, { mid: 'a' })
    expect(CHIPS.map(c => counts[c])).toEqual([5, 2, 1, 1, 1, 1, 1])
  })
})

describe('groupRows', () => {
  const books = new Map<string, Goals>([
    ['a', { goals: [goal(1), goal(2), goal(3, { parent: 1 })], tasks: [] }],
    ['b', { goals: [goal(1)], tasks: [] }],
  ])
  const rows = [
    row(1, { goal: 2, state: 'done' }),
    row(2, { goal: 3, state: 'todo' }),
    row(3, { goal: 1, state: 'todo', priority: 'P1' }),
    row(4, { goal: 1, state: 'doing' }),
    row(5, { goal: 9 }),
    row(6, { goal: 1 }, 'b'),
  ]

  test('by top goal, machines in order, the goal-less last on its machine; within, by state then priority', () => {
    const groups = groupRows(rows, 'goal', books, ['a', 'b'])
    expect(groups.map(g => [g.key, ids(g.rows)])).toEqual([
      ['goal:a:1', [4, 3, 2]],
      ['goal:a:2', [1]],
      ['goal:a:', [5]],
      ['goal:b:1', [6]],
    ])
    expect(groups.flatMap(g => ids(g.rows)).sort()).toEqual([1, 2, 3, 4, 5, 6])
  })

  test('by owner: the user first, no one last', () => {
    const owned = [row(1, { owner: 'bob' }), row(2), row(3, { owner: '@user' }), row(4, { owner: 'Ada' })]
    expect(groupRows(owned, 'owner', books, ['a']).map(g => g.key)).toEqual([
      'owner:@user',
      'owner:Ada',
      'owner:bob',
      'owner:',
    ])
  })

  test('by state, in the order states move', () => {
    expect(groupRows(rows, 'state', books, ['a', 'b']).map(g => g.key)).toEqual([
      'state:doing',
      'state:todo',
      'state:done',
    ])
  })
})

test('sortRows: by number either way, no due day last, by priority', () => {
  const [group] = groupRows(
    [row(2, { due: '2026-12-20' }), row(1), row(3, { due: '2026-12-13', priority: 'P0' })],
    'none',
    new Map(),
    [],
  )
  const order = (key: 'id' | 'due' | 'priority', desc = false) =>
    ids(sortRows(group ? [group] : [], { key, desc })[0]?.rows ?? [])
  expect(order('id')).toEqual([1, 2, 3])
  expect(order('id', true)).toEqual([3, 2, 1])
  expect(order('due')).toEqual([3, 2, 1])
  expect(order('due', true)).toEqual([2, 3, 1])
  expect(order('priority')).toEqual([3, 2, 1])
  expect(order('priority', true)).toEqual([3, 2, 1])
})

test('sortRows: an ended task sorts as having no due day', () => {
  const [group] = groupRows(
    [row(1, { state: 'done', due: '2026-12-01' }), row(2, { due: '2026-12-20' })],
    'none',
    new Map(),
    [],
  )
  expect(ids(sortRows(group ? [group] : [], { key: 'due', desc: false })[0]?.rows ?? [])).toEqual([2, 1])
})

test('ownerOrder: the user first, then names whatever their case, no one last', () => {
  expect(['bob', undefined, 'Ada', '@user'].sort(ownerOrder)).toEqual(['@user', 'Ada', 'bob', undefined])
})

describe('archived', () => {
  const rows = [
    { ...row(1, { state: 'done' }), archive: '2026-11-20-T1.json' },
    { ...row(2, { state: 'dropped' }), archive: '2026-12-11-G3.json' },
    { ...row(3, { state: 'done' }), archive: '2026-12-11-G3.json' },
  ]
  test('the done and dropped chips', () => {
    expect(ids(rows.filter(r => matches({ chip: 'done' }, r)))).toEqual([1, 3])
    expect(ids(rows.filter(r => matches({ chip: 'dropped' }, r)))).toEqual([2])
    const counts = chipCounts(rows, {})
    expect(ARCHIVED_CHIPS.map(c => counts[c])).toEqual([3, 2, 1])
  })
  test('grouped by archive file, in the order of the names given', () => {
    const groups = groupRows(rows, 'archive', new Map(), ['a'], ['2026-12-11-G3.json', '2026-11-20-T1.json'])
    expect(groups.map(g => [g.key, ids(g.rows)])).toEqual([
      ['archive:2026-12-11-G3.json', [3, 2]],
      ['archive:2026-11-20-T1.json', [1]],
    ])
  })
})
