// What the task pane shows, worked out from a task, its detail and its messages: the timeline in
// entries and days, who handed the task over, how long it took and the files it produced.

import type { Activity, Task } from './goals'
import { type Message, parseLink } from './messages'

/** One row of the timeline: what one actor did in one minute. A state change and an owner change
 * together show on one line, as when a task is sent back. */
export type Entry = { at: number; by: string; session?: string; items: Activity[] }

const MINUTE = 60_000
const PAIRED = new Set<Activity['kind']>(['state', 'owner'])

const joins = (a: Activity, b: Activity) =>
  a.by === b.by &&
  Math.floor(a.at / MINUTE) === Math.floor(b.at / MINUTE) &&
  PAIRED.has(a.kind) &&
  PAIRED.has(b.kind)

/** `activity`, oldest first, as entries, the newest first; notes, changes and the creation each
 * stand alone. */
export function mergeActivity(activity: Activity[]): Entry[] {
  const entries: Entry[] = []
  for (const a of activity) {
    const last = entries.at(-1)
    const prev = last?.items.at(-1)
    if (last && prev && joins(prev, a)) {
      last.items.push(a)
      last.at = a.at
      if (!last.session && a.session) last.session = a.session
    } else {
      entries.push({ at: a.at, by: a.by, ...(a.session ? { session: a.session } : {}), items: [a] })
    }
  }
  return entries.reverse()
}

/** Entries by the local day they fall on, the latest day first; `day` is its start. */
export function byDay(entries: Entry[]): { day: number; entries: Entry[] }[] {
  const days: { day: number; entries: Entry[] }[] = []
  for (const entry of entries) {
    const day = new Date(entry.at).setHours(0, 0, 0, 0)
    const last = days.at(-1)
    if (last?.day === day) last.entries.push(entry)
    else days.push({ day, entries: [entry] })
  }
  return days.sort((a, b) => b.day - a.day)
}

/** Who handed the task to `owner`: whoever last made them its owner, unless they took it themselves. */
export function handedBy(activity: Activity[], owner: string): string | undefined {
  const last = [...activity].reverse().find(a => a.kind === 'owner' && a.to === owner)
  return last && last.by !== owner ? last.by : undefined
}

export type Took = { n: number; unit: 'minute' | 'hour' | 'day' }

/** How long the task has taken: from its start to its end, or to `now`; nothing before it starts. */
export function took(task: Task, now: number): Took | undefined {
  if (task.startedAt === undefined) return undefined
  const ms = Math.max(0, (task.endedAt ?? now) - task.startedAt)
  if (ms < 60 * MINUTE) return { n: Math.max(1, Math.round(ms / MINUTE)), unit: 'minute' }
  if (ms < 24 * 60 * MINUTE) return { n: Math.round(ms / (60 * MINUTE)), unit: 'hour' }
  return { n: Math.round(ms / (24 * 60 * MINUTE)), unit: 'day' }
}

/** A file the task produced, and where it was given. */
export type Output = { path: string; from: { kind: 'task' } | { kind: 'message'; id: number } }

const filePath = (link: string | undefined) => {
  const found = link ? parseLink(link) : undefined
  return found?.kind === 'file' ? found.path : undefined
}

/** The files the task produced: its own link's, then those of its messages, the newest first; a
 * path once. */
export function outputs(link: string | undefined, messages: Message[]): Output[] {
  const found: Output[] = []
  const add = (path: string | undefined, from: Output['from']) => {
    if (path && !found.some(o => o.path === path)) found.push({ path, from })
  }
  add(filePath(link), { kind: 'task' })
  for (const m of [...messages].sort((a, b) => b.time - a.time))
    add(filePath(m.link), { kind: 'message', id: m.id })
  return found
}
