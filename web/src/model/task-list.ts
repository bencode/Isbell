// The All tasks page's list: which tasks a filter keeps, how many each state chip would show, the
// groups they fall in and the order within them. Pure, for the archived list to use as well.

import {
  ended,
  type Goal,
  type Goals,
  goalChain,
  goalOrder,
  rank,
  type Task,
  type TaskState,
  USER,
} from './goals'

/** A task on the list, with its machine; `archive`, the archive file it is in, for a task archived. */
export type Row = { mid: string; task: Task; archive?: string }

/** The state chips: everything, the user's own not ended, one state, or ended. */
export type Chip = 'all' | 'mine' | 'backlog' | 'todo' | 'doing' | 'review' | 'ended' | 'done' | 'dropped'
/** The chips of the tasks not archived. */
export const CHIPS: readonly Chip[] = ['all', 'mine', 'backlog', 'todo', 'doing', 'review', 'ended']
/** The chips of the tasks archived, every one ended. */
export const ARCHIVED_CHIPS: readonly Chip[] = ['all', 'done', 'dropped']
const ALL_CHIPS: readonly Chip[] = [...CHIPS, 'done', 'dropped']

export type ListFilter = {
  chip: Chip
  owner?: string | undefined
  mid?: string | undefined
  needle?: string | undefined
}

const inChip = (chip: Chip, task: Task) =>
  chip === 'all'
    ? true
    : chip === 'mine'
      ? task.owner === USER && !ended(task.state)
      : chip === 'ended'
        ? ended(task.state)
        : task.state === chip

const found = (needle: string | undefined, task: Task) => {
  const n = needle?.trim().toLowerCase()
  if (!n) return true
  return task.title.toLowerCase().includes(n) || n === `t${task.id}` || n === String(task.id)
}

/** Whether `row` is on the list as `filter` narrows it. */
export const matches = (filter: ListFilter, { mid, task }: Row) =>
  inChip(filter.chip, task) &&
  (!filter.owner || task.owner === filter.owner) &&
  (!filter.mid || mid === filter.mid) &&
  found(filter.needle, task)

/** How many rows each chip would show, under the other parts of `filter`. */
export function chipCounts(rows: Row[], filter: Omit<ListFilter, 'chip'>): Record<Chip, number> {
  const kept = rows.filter(row => matches({ ...filter, chip: 'all' }, row))
  return Object.fromEntries(
    ALL_CHIPS.map(chip => [chip, kept.filter(r => inChip(chip, r.task)).length]),
  ) as Record<Chip, number>
}

/** Owners in the order lists show them: the user first, then by name whatever its case, no one last. */
export function ownerOrder(a: string | undefined, b: string | undefined): number {
  const place = (o: string | undefined) => (o === USER ? 0 : o === undefined ? 2 : 1)
  return place(a) - place(b) || (a ?? '').toLowerCase().localeCompare((b ?? '').toLowerCase())
}

export type GroupBy = 'goal' | 'state' | 'owner' | 'none' | 'archive'

/** A group of rows under its head; a goal group is under its top goal. */
export type Group =
  | { kind: 'goal'; key: string; mid: string; goal: Goal | undefined; rows: Row[] }
  | { kind: 'state'; key: string; state: TaskState; rows: Row[] }
  | { kind: 'owner'; key: string; owner: string | undefined; rows: Row[] }
  | { kind: 'none'; key: 'all'; rows: Row[] }
  | { kind: 'archive'; key: string; name: string; rows: Row[] }

/** The order states come in: what moves first, what ended last. */
export const STATE_ORDER: readonly TaskState[] = ['doing', 'review', 'todo', 'backlog', 'done', 'dropped']

/** Within a group: by state, then priority, then the order the list had them. */
const inOrder = (rows: Row[]) =>
  rows
    .map((row, i) => ({ row, i }))
    .sort(
      (a, b) =>
        STATE_ORDER.indexOf(a.row.task.state) - STATE_ORDER.indexOf(b.row.task.state) ||
        rank(a.row.task) - rank(b.row.task) ||
        a.i - b.i,
    )
    .map(x => x.row)

function bucket<K>(rows: Row[], key: (row: Row) => K): Map<K, Row[]> {
  const groups = new Map<K, Row[]>()
  for (const row of rows) {
    const k = key(row)
    const group = groups.get(k)
    if (group) group.push(row)
    else groups.set(k, [row])
  }
  return groups
}

/** `rows` in groups. `books` by machine; `machines` in the order they show; `names`, the archive
 * files in the order they show, the newest first. */
export function groupRows(
  rows: Row[],
  by: GroupBy,
  books: ReadonlyMap<string, Goals>,
  machines: string[],
  names: string[] = [],
): Group[] {
  if (by === 'none') return [{ kind: 'none', key: 'all', rows: inOrder(rows) }]
  if (by === 'archive') {
    const at = (name: string) => {
      const i = names.indexOf(name)
      return i < 0 ? names.length : i
    }
    return [...bucket(rows, r => r.archive ?? '')]
      .sort(([a], [b]) => at(a) - at(b))
      .map(([name, kept]) => ({
        kind: 'archive' as const,
        key: `archive:${name}`,
        name,
        rows: inOrder(kept),
      }))
  }
  if (by === 'state')
    return STATE_ORDER.flatMap(state => {
      const kept = rows.filter(r => r.task.state === state)
      return kept.length
        ? [{ kind: 'state' as const, key: `state:${state}`, state, rows: inOrder(kept) }]
        : []
    })
  if (by === 'owner') {
    const groups = [...bucket(rows, r => r.task.owner)]
    return groups
      .sort(([a], [b]) => ownerOrder(a, b))
      .map(([owner, kept]) => ({
        kind: 'owner' as const,
        key: `owner:${owner ?? ''}`,
        owner,
        rows: inOrder(kept),
      }))
  }
  const orders = new Map([...books].map(([mid, book]) => [mid, goalOrder(book)]))
  const topOf = (row: Row) => goalChain(books.get(row.mid)?.goals ?? [], row.task.goal)[0]
  const groups = [...bucket(rows, r => `${r.mid}:${topOf(r)?.id ?? ''}`)].map(([key, kept]) => {
    const first = kept[0] as Row
    return {
      kind: 'goal' as const,
      key: `goal:${key}`,
      mid: first.mid,
      goal: topOf(first),
      rows: inOrder(kept),
    }
  })
  const at = (g: (typeof groups)[number]) => {
    const machine = machines.indexOf(g.mid)
    const goal = g.goal ? (orders.get(g.mid)?.get(g.goal.id) ?? 1e6) : 2e6
    return (machine < 0 ? machines.length : machine) * 1e7 + goal
  }
  return groups.sort((a, b) => at(a) - at(b))
}

export type SortKey = 'id' | 'due' | 'priority'
export type Sort = { key: SortKey; desc: boolean }

/** Each group's rows sorted by `sort`; ties keep the group's own order. A task with no due day, or
 * ended, and one with no priority, are last either way. */
export function sortRows(groups: Group[], sort: Sort | undefined): Group[] {
  if (!sort) return groups
  const sign = sort.desc ? -1 : 1
  const compare = (a: Task, b: Task) => {
    if (sort.key === 'id') return sign * (a.id - b.id)
    if (sort.key === 'priority') {
      if (!a.priority || !b.priority) return (a.priority ? 0 : 1) - (b.priority ? 0 : 1)
      return sign * (rank(a) - rank(b))
    }
    // An ended task shows when it ended, not its due day.
    const [x, y] = [a, b].map(t => (ended(t.state) ? undefined : t.due))
    if (!x || !y) return (x ? 0 : 1) - (y ? 0 : 1)
    return sign * x.localeCompare(y)
  }
  return groups.map(g => ({
    ...g,
    rows: g.rows
      .map((row, i) => ({ row, i }))
      .sort((a, b) => compare(a.row.task, b.row.task) || a.i - b.i)
      .map(x => x.row),
  }))
}
