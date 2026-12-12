// The user's goals on a machine and the tasks they break into (`isbell goal`, `isbell task`,
// crates/isbell/src/book/goals.rs): goals a tree, each in the order of its importance, tasks in the
// order to do them. Read only here.

import { type Choice, parseChoices } from './choices'
import { toWire } from './files/paths'

export const goalsPath = '~/.isbell/goals.json'

/** Where a task's detail is, from version 2 on: what counts as done, its text and link, what
 * happened to it and the sessions that touched it. */
export const taskDetailPath = (id: number) => `~/.isbell/tasks/T${id}.json`

/** 1 held each task's detail in `goals.json`; 2 keeps it in `taskDetailPath`. */
const VERSIONS = [1, 2]

/** How an owner names the user; an agent's name never starts with `@`. */
export const USER = '@user'

/** Backlog: noted, not yet decided on. Review: handed in, waiting to be accepted. */
export type TaskState = 'backlog' | 'todo' | 'doing' | 'review' | 'done' | 'dropped'
const TASK_STATES: readonly TaskState[] = ['backlog', 'todo', 'doing', 'review', 'done', 'dropped']

/** Whether `v` is one of the states a task can be in. */
export const isTaskState = (v: unknown): v is TaskState => TASK_STATES.includes(v as TaskState)
export type GoalState = 'open' | 'done' | 'dropped'

export type Goal = {
  id: number
  parent?: number
  title: string
  /** What counts as done. */
  outcome: string
  text?: string
  link?: string
  /** A date, as 2026-11-28. */
  due?: string
  /** A month (2026-11), an ISO week (2026-W48) or a day (2026-11-23). */
  period?: string
  state: GoalState
  createdAt: number
  endedAt?: number
}

/** An agent session that added or changed a task; `at` in milliseconds. */
export type TaskSession = { role?: string; agent: string; id: string; dir: string; at: number }

export type Task = {
  id: number
  goal: number
  title: string
  /** In the task with version 1 only (`detailed`); else in its detail. */
  outcome?: string
  text?: string
  link?: string
  /** Who handles it now: an agent's name, or `USER`. */
  owner?: string
  /** A date, as 2026-11-28. */
  due?: string
  /** The root of its project, as an absolute path. */
  project?: string
  state: TaskState
  /** P2, as the rest, is none. */
  priority?: 'P0' | 'P1'
  createdAt: number
  startedAt?: number
  endedAt?: number
  /** Empty unless `detailed`. */
  sessions: TaskSession[]
  choices: Choice[]
  /** Whether its detail is here, as version 1 had it, rather than in `taskDetailPath`. */
  detailed: boolean
}

/** One thing that happened to a task: when, by whom (an agent's name, or `USER`), and what. */
export type Activity = {
  at: number
  by: string
  session?: string
  kind: 'created' | 'state' | 'owner' | 'change' | 'note'
  from?: string
  to?: string
  field?: string
  text?: string
}

/** The rest of a task, read when it is opened. */
export type TaskDetail = {
  outcome?: string
  text?: string
  link?: string
  activity: Activity[]
  sessions: TaskSession[]
}

/** What the page reads of the file; the rest of it is for agents. */
export type Goals = { goals: Goal[]; tasks: Task[] }

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

const optional = (value: unknown, type: 'string' | 'number') => value === undefined || typeof value === type

const isGoal = (v: unknown) =>
  isObject(v) &&
  typeof v.id === 'number' &&
  optional(v.parent, 'number') &&
  typeof v.title === 'string' &&
  typeof v.outcome === 'string' &&
  ['text', 'link', 'due', 'period'].every(k => optional(v[k], 'string')) &&
  ['open', 'done', 'dropped'].includes(v.state as string) &&
  typeof v.createdAt === 'number' &&
  optional(v.endedAt, 'number')

const isSession = (v: unknown) =>
  isObject(v) &&
  optional(v.role, 'string') &&
  typeof v.agent === 'string' &&
  typeof v.id === 'string' &&
  typeof v.dir === 'string' &&
  typeof v.at === 'number'

const isTask = (v: unknown) =>
  isObject(v) &&
  typeof v.id === 'number' &&
  typeof v.goal === 'number' &&
  typeof v.title === 'string' &&
  ['outcome', 'text', 'link', 'owner', 'project', 'due'].every(k => optional(v[k], 'string')) &&
  TASK_STATES.includes(v.state as TaskState) &&
  (v.priority === undefined || v.priority === 'P0' || v.priority === 'P1') &&
  typeof v.createdAt === 'number' &&
  optional(v.startedAt, 'number') &&
  optional(v.endedAt, 'number') &&
  (v.sessions === undefined || (Array.isArray(v.sessions) && v.sessions.every(isSession))) &&
  parseChoices(v.choices) !== undefined

const parsed = (text: string): unknown => {
  try {
    return JSON.parse(text)
  } catch (err) {
    if (err instanceof SyntaxError) return undefined
    throw err
  }
}

/** A goal as a book or an archive holds it; undefined when it is none. */
export const readGoal = (v: unknown): Goal | undefined => (isGoal(v) ? (v as Goal) : undefined)

/** A task as a book or an archive holds it; undefined when it is none. `detailed`: whether it holds
 * its detail itself, as version 1 did. */
export function readTask(v: unknown, detailed: boolean): Task | undefined {
  if (!isTask(v)) return undefined
  const t = v as Omit<Task, 'sessions' | 'choices' | 'detailed'> & {
    sessions?: TaskSession[]
    choices?: Choice[]
  }
  return {
    ...t,
    // isbell on Windows writes it with '\'.
    ...(t.project === undefined ? {} : { project: toWire(t.project) }),
    sessions: t.sessions ?? [],
    choices: parseChoices(t.choices) ?? [],
    detailed,
  }
}

/** The goals and tasks `text` holds; undefined when it is no such file. */
export function parseGoals(text: string): Goals | undefined {
  const file = parsed(text)
  const ok =
    isObject(file) &&
    VERSIONS.includes(file.version as number) &&
    Array.isArray(file.goals) &&
    file.goals.every(isGoal) &&
    Array.isArray(file.tasks) &&
    file.tasks.every(isTask)
  if (!ok) return undefined
  const detailed = file.version === 1
  return {
    goals: (file.goals as unknown[]).flatMap(g => readGoal(g) ?? []),
    tasks: (file.tasks as unknown[]).flatMap(t => readTask(t, detailed) ?? []),
  }
}

const isActivity = (v: unknown) =>
  isObject(v) &&
  typeof v.at === 'number' &&
  typeof v.by === 'string' &&
  typeof v.kind === 'string' &&
  ['session', 'from', 'to', 'field', 'text'].every(k => optional(v[k], 'string'))

/** The detail `text` holds; undefined when it is no such file. */
export const parseTaskDetail = (text: string): TaskDetail | undefined => readTaskDetail(parsed(text))

/** A task's detail as its file or an archive holds it; undefined when it is none. Kinds of activity
 * the page does not know are left out. */
export function readTaskDetail(file: unknown): TaskDetail | undefined {
  const ok =
    isObject(file) &&
    ['outcome', 'text', 'link'].every(k => optional(file[k], 'string')) &&
    (file.activity === undefined || (Array.isArray(file.activity) && file.activity.every(isActivity))) &&
    (file.sessions === undefined || (Array.isArray(file.sessions) && file.sessions.every(isSession)))
  if (!ok) return undefined
  const kinds = ['created', 'state', 'owner', 'change', 'note']
  return {
    ...(file.outcome === undefined ? {} : { outcome: file.outcome as string }),
    ...(file.text === undefined ? {} : { text: file.text as string }),
    ...(file.link === undefined ? {} : { link: file.link as string }),
    activity: ((file.activity ?? []) as Activity[]).filter(a => kinds.includes(a.kind)),
    sessions: (file.sessions ?? []) as TaskSession[],
  }
}

/** The detail a task of version 1 holds itself. */
export const inlineDetail = (task: Task): TaskDetail => ({
  ...(task.outcome === undefined ? {} : { outcome: task.outcome }),
  ...(task.text === undefined ? {} : { text: task.text }),
  ...(task.link === undefined ? {} : { link: task.link }),
  activity: [],
  sessions: task.sessions,
})

/** An owner as the page shows it: the user as `me`. */
export const ownerLabel = (owner: string, me: string) => (owner === USER ? me : owner)

export const ended = (state: TaskState | GoalState) => state === 'done' || state === 'dropped'

const RANK = { P0: 0, P1: 1 }
export const rank = (task: Task) => (task.priority ? RANK[task.priority] : 2)

/** Doing, or handed in and waiting to be accepted. */
export const underWay = (state: TaskState) => state === 'doing' || state === 'review'

/** What is being done now: the tasks under way, the most pressing first, then the longest going;
 * then those done since `dayStart`, in the order they were. */
export function nowTasks<T extends { task: Task }>(items: T[], dayStart: number): T[] {
  const doing = items
    .filter(({ task }) => underWay(task.state))
    .sort((a, b) => rank(a.task) - rank(b.task) || (a.task.startedAt ?? 0) - (b.task.startedAt ?? 0))
  const doneToday = items
    .filter(({ task }) => task.state === 'done' && (task.endedAt ?? 0) >= dayStart)
    .sort((a, b) => (a.task.endedAt ?? 0) - (b.task.endedAt ?? 0))
  return [...doing, ...doneToday]
}

/** A task a role does, and how many more it does. */
export type Doing = { task: Task; more: number }

/** What a role does now: the first of the tasks it handles that are under way, in `nowTasks`' order,
 * and how many more there are. A role is a name whatever its case. */
export function doingFor(book: Goals | undefined, role: string): Doing | undefined {
  const name = role.toLowerCase()
  const mine = (book?.tasks ?? []).filter(t => underWay(t.state) && t.owner?.toLowerCase() === name)
  const [first, ...rest] = nowTasks(
    mine.map(task => ({ task })),
    Number.POSITIVE_INFINITY,
  )
  return first ? { task: first.task, more: rest.length } : undefined
}

/** The tasks to do, the most pressing first, else in the order the book has them; then those in the
 * backlog, as they come. */
export const todoTasks = <T extends { task: Task }>(items: T[]): T[] => [
  ...items.filter(({ task }) => task.state === 'todo').sort((a, b) => rank(a.task) - rank(b.task)),
  ...items.filter(({ task }) => task.state === 'backlog'),
]

/** The goal `id` and those above it, the top one first; none when there is no such goal. */
export function goalChain(goals: Goal[], id: number): Goal[] {
  const chain: Goal[] = []
  const seen = new Set<number>()
  for (let at: number | undefined = id; at !== undefined && !seen.has(at); ) {
    seen.add(at)
    const goal = goals.find(g => g.id === at)
    if (!goal) break
    chain.unshift(goal)
    at = goal.parent
  }
  return chain
}

/** A due day against today, both YYYY-MM-DD in local time; `days` is due less today. */
export type Due = { kind: 'over' | 'soon' | 'later'; days: number }

const SOON_DAYS = 3

const dayNumber = (day: string) => {
  const [y, m, d] = day.split('-').map(Number)
  return Math.round(Date.UTC(y ?? 0, (m ?? 1) - 1, d ?? 1) / 86_400_000)
}

/** How near `due` is: past it, within three days, or later. */
export function dueState(due: string, today: string): Due {
  const days = dayNumber(due) - dayNumber(today)
  return { kind: days < 0 ? 'over' : days <= SOON_DAYS ? 'soon' : 'later', days }
}

/** The day `ms` falls on, as YYYY-MM-DD in local time. */
export function localDay(ms: number): string {
  const d = new Date(ms)
  const two = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`
}

/** Each goal's place when the tree is walked depth first, parents before children, by its id. */
export function goalOrder(book: Goals): Map<number, number> {
  const order = new Map<number, number>()
  const walk = (nodes: GoalNode[]) => {
    for (const node of nodes) {
      order.set(node.goal.id, order.size)
      walk(node.children)
    }
  }
  walk(treeOf(book.goals, []))
  return order
}

/** Every task of `shelves`, each with where its goal comes in the goal trees, machine by machine:
 * what `byGoal` sorts groups by. A task whose goal is gone comes first on its machine. */
export function orderedTasks<S extends { book: Goals }>(
  shelves: S[],
): { shelf: S; task: Task; at: number }[] {
  return shelves.flatMap((shelf, n) => {
    const order = goalOrder(shelf.book)
    return shelf.book.tasks.map(task => ({ shelf, task, at: n * 1e6 + (order.get(task.goal) ?? 0) }))
  })
}

/** The Now view of the right column. Each task not ended is in exactly one of the first four parts:
 * the user's own, then by state; `doneToday` holds those done since `dayStart`. */
export type NowBoard<T> = { mine: T[]; underWay: T[]; todo: T[]; backlog: T[]; doneToday: T[] }

export function nowBoard<T extends { task: Task }>(items: T[], dayStart: number): NowBoard<T> {
  const open = items.filter(({ task }) => !ended(task.state))
  const others = open.filter(({ task }) => task.owner !== USER)
  const byRank = (list: T[]) =>
    list.map((item, i) => ({ item, i })).sort((a, b) => rank(a.item.task) - rank(b.item.task) || a.i - b.i)
  return {
    mine: byRank(open.filter(({ task }) => task.owner === USER)).map(x => x.item),
    underWay: others
      .filter(({ task }) => underWay(task.state))
      .sort((a, b) => rank(a.task) - rank(b.task) || (a.task.startedAt ?? 0) - (b.task.startedAt ?? 0)),
    todo: byRank(others.filter(({ task }) => task.state === 'todo')).map(x => x.item),
    backlog: others.filter(({ task }) => task.state === 'backlog'),
    doneToday: items
      .filter(({ task }) => task.state === 'done' && (task.endedAt ?? 0) >= dayStart)
      .sort((a, b) => (a.task.endedAt ?? 0) - (b.task.endedAt ?? 0)),
  }
}

/** `items` grouped by `key`, the groups sorted by `order` of their first item, each keeping its
 * items' order. */
export function byGoal<T>(
  items: T[],
  key: (item: T) => string,
  order: (item: T) => number,
): { key: string; items: T[] }[] {
  return [...groupBy(items, key)]
    .map(([k, group]) => ({ key: k, items: group, at: order(group[0] as T) }))
    .sort((a, b) => a.at - b.at)
    .map(({ key: k, items: group }) => ({ key: k, items: group }))
}

/** `items` by `key`, each group in their order. */
function groupBy<T, K>(items: T[], key: (item: T) => K) {
  const groups = new Map<K, T[]>()
  for (const item of items) {
    const group = groups.get(key(item))
    if (group) group.push(item)
    else groups.set(key(item), [item])
  }
  return groups
}

export type GoalNode = { goal: Goal; tasks: Task[]; children: GoalNode[] }

/** `goals` as a tree in their order, each with its own of `tasks`; one whose parent is not among
 * them stands at the top. */
function treeOf(goals: Goal[], tasks: Task[]): GoalNode[] {
  const ids = new Set(goals.map(g => g.id))
  const top = (g: Goal) => g.parent === undefined || !ids.has(g.parent)
  const tasksOf = groupBy(tasks, t => t.goal)
  const childrenOf = groupBy(
    goals.filter(g => !top(g)),
    g => g.parent,
  )
  const nodeOf = (goal: Goal): GoalNode => ({
    goal,
    tasks: tasksOf.get(goal.id) ?? [],
    children: (childrenOf.get(goal.id) ?? []).map(nodeOf),
  })
  return goals.filter(top).map(nodeOf)
}

/** The goals not ended, as a tree in their order, each with its tasks not ended. One whose parent
 * has ended, or is gone, stands at the top. */
export const openTree = ({ goals, tasks }: Goals): GoalNode[] =>
  treeOf(
    goals.filter(g => !ended(g.state)),
    tasks.filter(t => !ended(t.state)),
  )

/** Which goals and tasks a list shows: not ended, all, done or dropped. */
export type Show = 'open' | 'all' | 'done' | 'dropped'

/** What the full list is narrowed to: by state, by the role that follows a task, by words. */
export type TaskFilter = { show: Show; owner?: string | undefined; needle?: string | undefined }

const shows = (show: Show, state: TaskState | GoalState) =>
  show === 'all' || (show === 'open' ? !ended(state) : state === show)

const holds = (needle: string | undefined, ...texts: (string | undefined)[]) =>
  !needle || texts.some(text => text?.toLowerCase().includes(needle.toLowerCase()))

export const picksTask = ({ show, owner, needle }: TaskFilter, t: Task) =>
  shows(show, t.state) && (!owner || t.owner === owner) && holds(needle, t.title, t.text)

/** A goal is picked for itself only while no owner is asked for: goals have none. */
export const picksGoal = ({ show, owner, needle }: TaskFilter, g: Goal) =>
  shows(show, g.state) && !owner && holds(needle, g.title)

/** Every goal as a tree with the tasks `filter` picks, keeping a goal picked itself, holding a task
 * picked or above one kept. */
export function pickedTree(book: Goals, filter: TaskFilter): GoalNode[] {
  const pruned = (nodes: GoalNode[]): GoalNode[] =>
    nodes.flatMap(node => {
      const children = pruned(node.children)
      const kept = picksGoal(filter, node.goal) || node.tasks.length > 0 || children.length > 0
      return kept ? [{ ...node, children }] : []
    })
  return pruned(
    treeOf(
      book.goals,
      book.tasks.filter(t => picksTask(filter, t)),
    ),
  )
}

export type Progress = { done: number; total: number }

/** How far each goal is, its own tasks and those of the goals under it, whatever a list shows. */
export function progressOf(book: Goals): ReadonlyMap<number, Progress> {
  const progress = new Map<number, Progress>()
  const walk = (node: GoalNode): Progress => {
    const sum = node.children
      .map(walk)
      .reduce((a, b) => ({ done: a.done + b.done, total: a.total + b.total }), {
        done: node.tasks.filter(t => t.state === 'done').length,
        total: node.tasks.length,
      })
    progress.set(node.goal.id, sum)
    return sum
  }
  treeOf(book.goals, book.tasks).forEach(walk)
  return progress
}

/** A goal's period or due date, short: Nov, W48, 11/23. */
export function periodLabel(locale: string, value: string) {
  const month = /^(\d{4})-(\d{2})$/.exec(value)
  if (month)
    return new Date(Number(month[1]), Number(month[2]) - 1).toLocaleDateString(locale, { month: 'short' })
  const week = /^\d{4}-(W\d{2})$/.exec(value)
  if (week) return week[1]
  const day = /^\d{4}-(\d{2})-(\d{2})$/.exec(value)
  return day ? `${Number(day[1])}/${Number(day[2])}` : value
}

/** The tasks not ended under a goal, its own and those of the goals under it. */
export const taskCount = (node: GoalNode): number =>
  node.tasks.length + node.children.reduce((n, child) => n + taskCount(child), 0)
