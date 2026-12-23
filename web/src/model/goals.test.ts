import { describe, expect, test } from 'vitest'
import {
  byGoal,
  doingFor,
  dueState,
  type Goal,
  type GoalNode,
  type Goals,
  goalChain,
  goalOrder,
  isTaskState,
  localDay,
  nowBoard,
  nowTasks,
  openTree,
  orderedTasks,
  ownerLabel,
  parseGoals,
  parseTaskDetail,
  periodLabel,
  pickedTree,
  progressOf,
  type Task,
  type TaskFilter,
  todoTasks,
  USER,
} from './goals'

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
  title: `T${id}`,
  state: 'todo',
  createdAt: 1,
  sessions: [],
  choices: [],
  detailed: true,
  ...extra,
})

const shape = (n: GoalNode): unknown => ({
  id: n.goal.id,
  tasks: n.tasks.map(t => t.id),
  children: n.children.map(shape),
})

describe('parseGoals', () => {
  test("reads a task's project, which isbell on Windows writes with '\\', as the web reads paths", () => {
    const task = { id: 1, goal: 1, title: 'Build', state: 'todo', createdAt: 1, project: 'C:\\w\\app' }
    const goal = { id: 1, title: 'Ship', outcome: 'shipped', state: 'open', createdAt: 1 }
    const text = JSON.stringify({ version: 1, lastGoal: 1, lastTask: 1, goals: [goal], tasks: [task] })
    expect(parseGoals(text)?.tasks[0]?.project).toBe('C:/w/app')
  })

  test('reads what the CLI writes, a task with no sessions having none', () => {
    const text = JSON.stringify({
      version: 1,
      lastGoal: 1,
      lastTask: 1,
      goals: [{ id: 1, title: 'Ship', outcome: 'shipped', state: 'open', createdAt: 1 }],
      tasks: [{ id: 1, goal: 1, title: 'Build', state: 'doing', priority: 'P0', createdAt: 1, startedAt: 2 }],
    })
    expect(parseGoals(text)).toEqual({
      goals: [{ id: 1, title: 'Ship', outcome: 'shipped', state: 'open', createdAt: 1 }],
      tasks: [
        {
          id: 1,
          goal: 1,
          title: 'Build',
          state: 'doing',
          priority: 'P0',
          createdAt: 1,
          startedAt: 2,
          sessions: [],
          choices: [],
          detailed: true,
        },
      ],
    })
  })

  test('reads version 2, whose tasks keep their detail in their own file, in any state, with a due date', () => {
    const text = JSON.stringify({
      version: 2,
      lastGoal: 1,
      lastTask: 2,
      goals: [{ id: 1, title: 'Ship', outcome: 'shipped', state: 'open', createdAt: 1 }],
      tasks: [
        { id: 1, goal: 1, title: 'Note', state: 'backlog', createdAt: 1 },
        {
          id: 2,
          goal: 1,
          title: 'Check',
          state: 'review',
          owner: '@user',
          due: '2026-12-20',
          createdAt: 1,
          startedAt: 2,
        },
      ],
    })
    const book = parseGoals(text)
    expect(book?.tasks.map(t => [t.state, t.detailed, t.due])).toEqual([
      ['backlog', false, undefined],
      ['review', false, '2026-12-20'],
    ])
  })

  test('reads task choices and rejects malformed choices', () => {
    const text = JSON.stringify({
      version: 1,
      lastGoal: 1,
      lastTask: 1,
      goals: [{ id: 1, title: 'Ship', outcome: 'shipped', state: 'open', createdAt: 1 }],
      tasks: [
        {
          id: 1,
          goal: 1,
          title: 'Build',
          state: 'todo',
          createdAt: 1,
          choices: [{ label: 'Plan' }, { label: 'Run', prompt: 'Execute step' }],
        },
      ],
    })
    expect(parseGoals(text)?.tasks[0]?.choices).toEqual([
      { label: 'Plan' },
      { label: 'Run', prompt: 'Execute step' },
    ])
    const bad = JSON.stringify({
      version: 1,
      lastGoal: 1,
      lastTask: 1,
      goals: [{ id: 1, title: 'Ship', outcome: 'shipped', state: 'open', createdAt: 1 }],
      tasks: [{ id: 1, goal: 1, title: 'Build', state: 'todo', createdAt: 1, choices: [{}] }],
    })
    expect(parseGoals(bad)).toBeUndefined()
  })

  test.each([
    ['not JSON', '{'],
    ['another version', '{"version":3,"goals":[],"tasks":[]}'],
    ['a goal with no outcome', '{"version":1,"goals":[{"id":1,"title":"a","state":"open"}],"tasks":[]}'],
    [
      'a goal with no time it was added',
      '{"version":1,"goals":[{"id":1,"title":"a","outcome":"b","state":"open"}],"tasks":[]}',
    ],
    [
      'a task in no state',
      '{"version":1,"goals":[],"tasks":[{"id":1,"goal":1,"title":"a","state":"later"}]}',
    ],
  ])('%s is no goals', (_, text) => {
    expect(parseGoals(text)).toBeUndefined()
  })
})

test('now: the tasks doing, the most pressing then the longest going, then those done today', () => {
  const items = [
    task(1, { state: 'doing', startedAt: 1 }),
    task(2, { state: 'doing', priority: 'P1', startedAt: 5 }),
    task(3, { state: 'doing', priority: 'P0', startedAt: 9 }),
    task(4, { state: 'done', endedAt: 120 }),
    task(5, { state: 'done', endedAt: 50 }),
    task(6, { state: 'dropped', endedAt: 130 }),
    task(7, { state: 'todo' }),
    task(8, { state: 'doing', priority: 'P1', startedAt: 2 }),
    task(9, { state: 'review', startedAt: 3 }),
  ].map(t => ({ task: t }))
  expect(nowTasks(items, 100).map(i => i.task.id)).toEqual([3, 8, 2, 1, 9, 4])
})

test('to do: the most pressing first, else in the order of the book; then the backlog', () => {
  const items = [
    task(7, { state: 'backlog', priority: 'P0' }),
    task(1),
    task(2, { priority: 'P1' }),
    task(3, { state: 'doing', priority: 'P0' }),
    task(4),
    task(5, { priority: 'P0' }),
    task(6, { priority: 'P1' }),
  ].map(t => ({ task: t }))
  expect(todoTasks(items).map(i => i.task.id)).toEqual([5, 2, 6, 1, 4, 7])
})

test("what a role does: the most pressing of its tasks doing, whatever its name's case, and how many more", () => {
  const book: Goals = {
    goals: [],
    tasks: [
      task(1, { state: 'doing', owner: 'Luban' }),
      task(2, { state: 'todo', owner: 'Luban' }),
      task(3, { state: 'doing', owner: 'luban', priority: 'P0' }),
      task(4, { state: 'doing', owner: 'Mozi' }),
      task(5, { state: 'review', owner: 'Luban' }),
    ],
  }
  expect(doingFor(book, 'LUBAN')).toEqual({ task: book.tasks[2], more: 2 })
  expect(doingFor(book, 'Zhang')).toBeUndefined()
  expect(doingFor(undefined, 'Luban')).toBeUndefined()
})

describe('parseTaskDetail', () => {
  test('reads what the CLI writes, leaving out kinds of activity the page does not know', () => {
    const text = JSON.stringify({
      outcome: 'it holds',
      activity: [
        { at: 1, by: 'Ada', kind: 'created' },
        { at: 2, by: 'Ada', session: 's1', kind: 'state', from: 'todo', to: 'doing' },
        { at: 3, by: '@user', kind: 'later' },
      ],
      sessions: [{ agent: 'claude', id: 's1', dir: '/', at: 2 }],
    })
    const d = parseTaskDetail(text)
    expect(d?.outcome).toBe('it holds')
    expect(d?.activity.map(a => a.kind)).toEqual(['created', 'state'])
    expect(d?.sessions).toHaveLength(1)
    expect(parseTaskDetail('{}')).toEqual({ activity: [], sessions: [] })
    expect(parseTaskDetail('{"outcome":1}')).toBeUndefined()
  })

  test('the user is shown as me', () => {
    expect(ownerLabel('@user', 'Me')).toBe('Me')
    expect(ownerLabel('Ada', 'Me')).toBe('Ada')
  })
})

describe('openTree', () => {
  const book: Goals = {
    goals: [
      goal(1),
      goal(2, { parent: 1 }),
      goal(3, { parent: 1, state: 'done' }),
      goal(4, { parent: 3 }),
      goal(5, { parent: 9 }),
    ],
    tasks: [
      task(1, { goal: 1 }),
      task(2, { goal: 2, state: 'doing' }),
      task(3, { goal: 2, state: 'done' }),
      task(4, { goal: 4 }),
    ],
  }

  test('the goals not ended with their tasks not ended, one under an ended or missing goal at the top', () => {
    const tree = openTree(book)
    expect(tree.map(shape)).toEqual([
      { id: 1, tasks: [1], children: [{ id: 2, tasks: [2], children: [] }] },
      { id: 4, tasks: [4], children: [] },
      { id: 5, tasks: [], children: [] },
    ])
  })
})

describe('the full list', () => {
  const book: Goals = {
    goals: [
      goal(1, { title: 'Ship v2' }),
      goal(2, { parent: 1, title: 'Roles' }),
      goal(3, { state: 'done' }),
    ],
    tasks: [
      task(1, { goal: 2, owner: 'Euler', title: 'Name agents' }),
      task(2, { goal: 2, state: 'done', owner: 'Gauss' }),
      task(3, { goal: 3, state: 'done', text: 'Read the roles first' }),
      task(4, { goal: 3, state: 'dropped' }),
    ],
  }
  const tree = (filter: TaskFilter) => pickedTree(book, filter).map(shape)

  test('not ended: the open goals with their open tasks', () => {
    expect(tree({ show: 'open' })).toEqual([
      { id: 1, tasks: [], children: [{ id: 2, tasks: [1], children: [] }] },
    ])
  })

  test('done: the tasks done, with the goals above them, and the goals done', () => {
    expect(tree({ show: 'done' })).toEqual([
      { id: 1, tasks: [], children: [{ id: 2, tasks: [2], children: [] }] },
      { id: 3, tasks: [3], children: [] },
    ])
  })

  test('an owner leaves the goals only above their tasks', () => {
    expect(tree({ show: 'all', owner: 'Gauss' })).toEqual([
      { id: 1, tasks: [], children: [{ id: 2, tasks: [2], children: [] }] },
    ])
  })

  test('words find a task by its title or text, a goal by its title', () => {
    expect(tree({ show: 'all', needle: 'ROLES' })).toEqual([
      { id: 1, tasks: [], children: [{ id: 2, tasks: [], children: [] }] },
      { id: 3, tasks: [3], children: [] },
    ])
  })

  test('progress counts the tasks under every level, whatever is shown', () => {
    const progress = progressOf(book)
    expect([1, 2, 3].map(id => progress.get(id))).toEqual([
      { done: 1, total: 2 },
      { done: 1, total: 2 },
      { done: 1, total: 2 },
    ])
  })
})

describe('dueState', () => {
  test.each([
    ['2026-12-11', 'over', -1],
    ['2026-12-12', 'soon', 0],
    ['2026-12-15', 'soon', 3],
    ['2026-12-16', 'later', 4],
    ['2027-01-02', 'later', 21],
  ] as const)('%s against 2026-12-12 is %s', (due, kind, days) => {
    expect(dueState(due, '2026-12-12')).toEqual({ kind, days })
  })

  test('across a month', () => {
    expect(dueState('2026-12-01', '2026-11-30')).toEqual({ kind: 'soon', days: 1 })
  })

  test('the local day', () => {
    expect(localDay(new Date(2026, 0, 5, 23, 59).getTime())).toBe('2026-01-05')
  })
})

describe('nowBoard', () => {
  const items = [
    task(1, { state: 'review', owner: USER, startedAt: 1 }),
    task(2, { state: 'todo', owner: USER }),
    task(3, { state: 'review', owner: 'Ada', startedAt: 2 }),
    task(4, { state: 'doing', owner: 'Bob', priority: 'P0', startedAt: 9 }),
    task(5, { state: 'todo' }),
    task(6, { state: 'todo', priority: 'P1' }),
    task(7, { state: 'backlog' }),
    task(8, { state: 'done', endedAt: 120 }),
    task(9, { state: 'done', endedAt: 50 }),
    task(10, { state: 'dropped', endedAt: 130, owner: USER }),
  ].map(t => ({ task: t }))
  const board = nowBoard(items, 100)
  const ids = (list: { task: Task }[]) => list.map(i => i.task.id)

  test("the user's own come first, whatever their state, then by state", () => {
    expect(ids(board.mine)).toEqual([1, 2])
    expect(ids(board.underWay)).toEqual([4, 3])
    expect(ids(board.todo)).toEqual([6, 5])
    expect(ids(board.backlog)).toEqual([7])
    expect(ids(board.doneToday)).toEqual([8])
  })

  test('each task not ended is in exactly one part', () => {
    const parts = [board.mine, board.underWay, board.todo, board.backlog].flatMap(ids)
    expect(new Set(parts).size).toBe(parts.length)
    expect(parts.sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7])
  })
})

test('goals in the order of the tree, and items grouped by them', () => {
  const book: Goals = { goals: [goal(1), goal(2), goal(3, { parent: 1 })], tasks: [] }
  const order = goalOrder(book)
  expect([1, 3, 2].map(id => order.get(id))).toEqual([0, 1, 2])
  const items = [task(1, { goal: 2 }), task(2, { goal: 3 }), task(3, { goal: 2 }), task(4, { goal: 1 })]
  const groups = byGoal(
    items,
    t => String(t.goal),
    t => order.get(t.goal) ?? 0,
  )
  expect(groups.map(g => [g.key, g.items.map(t => t.id)])).toEqual([
    ['1', [4]],
    ['3', [2]],
    ['2', [1, 3]],
  ])
})

test('tasks of every machine, in the order of their goal trees, machine by machine', () => {
  const shelves = [
    {
      name: 'a',
      book: {
        goals: [goal(1), goal(2), goal(3, { parent: 1 })],
        tasks: [task(1, { goal: 2 }), task(2, { goal: 3 }), task(3, { goal: 9 })],
      },
    },
    { name: 'b', book: { goals: [goal(1)], tasks: [task(4, { goal: 1 })] } },
  ]
  const items = orderedTasks(shelves)
  expect(items.map(i => [i.shelf.name, i.task.id])).toEqual([
    ['a', 1],
    ['a', 2],
    ['a', 3],
    ['b', 4],
  ])
  const groups = byGoal(
    items,
    i => `${i.shelf.name}:${i.task.goal}`,
    i => i.at,
  )
  // A task whose goal is gone first on its machine; then by the tree, sub-goals under their parent.
  expect(groups.map(g => g.key)).toEqual(['a:9', 'a:3', 'a:2', 'b:1'])
})

describe('goalChain', () => {
  const goals = [
    goal(1),
    goal(2, { parent: 1 }),
    goal(3, { parent: 2 }),
    goal(8, { parent: 9 }),
    goal(9, { parent: 8 }),
  ]
  test('the top goal first', () => {
    expect(goalChain(goals, 3).map(g => g.id)).toEqual([1, 2, 3])
  })
  test('none for a goal not there, and a loop ends', () => {
    expect(goalChain(goals, 7)).toEqual([])
    expect(goalChain(goals, 8).map(g => g.id)).toEqual([9, 8])
  })
})

test('isTaskState', () => {
  expect(['backlog', 'review', 'dropped'].every(isTaskState)).toBe(true)
  expect([undefined, 'open', 3].some(isTaskState)).toBe(false)
})

test('periodLabel formats ISO weeks for zh and en locales', () => {
  expect(periodLabel('en', '2026-W48')).toBe('W48')
  expect(periodLabel('zh-CN', '2026-W48')).toBe('第 48 周')
  expect(periodLabel('zh-CN', '2026-W03')).toBe('第 3 周')
})
