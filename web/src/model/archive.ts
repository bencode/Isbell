// The goals and tasks put away once ended, in `~/.isbell/archive/`: one file per archiving, as
// crates/isbell/src/book/archive.rs writes it, named for the day and what it holds
// (`2026-12-11-G4.json`, `2026-12-11-T8-T9.json`). Read only here.

import {
  type Goal,
  periodLabel,
  readGoal,
  readTask,
  readTaskDetail,
  type Task,
  type TaskDetail,
} from './goals'

export const archiveDir = '~/.isbell/archive'
export const archivePath = (name: string) => `${archiveDir}/${name}`

/** One archive file. */
export type Archive = {
  name: string
  archivedAt: number
  goals: Goal[]
  tasks: { task: Task; detail: TaskDetail }[]
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

/** The archive `text` holds, under `name`; undefined when it is not one. */
export function parseArchive(name: string, text: string): Archive | undefined {
  let file: unknown
  try {
    file = JSON.parse(text)
  } catch {
    return undefined
  }
  if (!isObject(file) || file.version !== 1 || typeof file.archivedAt !== 'number') return undefined
  const goalsIn = file.goals ?? []
  const tasksIn = file.tasks ?? []
  if (!Array.isArray(goalsIn) || !Array.isArray(tasksIn)) return undefined
  const goals = goalsIn.map(readGoal)
  const tasks = tasksIn.map(entry => {
    if (!isObject(entry)) return undefined
    const task = readTask(entry.task, false)
    const detail = readTaskDetail(entry.detail ?? {})
    return task && detail ? { task, detail } : undefined
  })
  if (goals.some(g => !g) || tasks.some(t => !t)) return undefined
  return {
    name,
    archivedAt: file.archivedAt,
    goals: goals as Goal[],
    tasks: tasks as { task: Task; detail: TaskDetail }[],
  }
}

/** The archive files of a listing, the newest first: their names start with the day. */
export const archiveNames = (entries: { name: string; kind: string }[]): string[] =>
  entries
    .filter(e => e.kind === 'file' && e.name.endsWith('.json') && !e.name.startsWith('.'))
    .map(e => e.name)
    .sort((a, b) => b.localeCompare(a))

/** How an archive is called on the page: its day, then its top goal, or its tasks' numbers. */
export function archiveLabel(a: Archive, locale: string): { day: string; what: string } {
  const day = periodLabel(locale, a.name.slice(0, 10)) ?? a.name.slice(0, 10)
  const ids = new Set(a.goals.map(g => g.id))
  const top = a.goals.find(g => g.parent === undefined || !ids.has(g.parent))
  if (top) return { day, what: `G${top.id} ${top.title}` }
  const numbers = a.tasks.map(t => t.task.id).sort((x, y) => x - y)
  const [first] = numbers
  const last = numbers.at(-1)
  const what = first === undefined ? '' : first === last ? `T${first}` : `T${first}–T${last}`
  return { day, what }
}
