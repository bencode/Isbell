import { describe, expect, test } from 'vitest'
import type { Activity, Task } from './goals'
import type { Message } from './messages'
import { byDay, handedBy, mergeActivity, outputs, took } from './task-pane'

const M = 60_000
const at = (minutes: number) => new Date(2026, 11, 12, 10, 0).getTime() + minutes * M
const act = (
  kind: Activity['kind'],
  minutes: number,
  by = 'Ada',
  extra: Partial<Activity> = {},
): Activity => ({
  kind,
  at: at(minutes),
  by,
  ...extra,
})

describe('mergeActivity', () => {
  test('a state and an owner change by one actor in one minute make one entry, the newest first', () => {
    const entries = mergeActivity([
      act('created', 0),
      act('state', 5, 'Ada', { from: 'review', to: 'doing' }),
      act('owner', 5, 'Ada', { from: '@user', to: 'Bob', session: 's1' }),
    ])
    expect(entries.map(e => e.items.map(i => i.kind))).toEqual([['state', 'owner'], ['created']])
    expect(entries[0]?.session).toBe('s1')
  })

  test('another minute, another actor, a note or a change stand apart', () => {
    const kinds = (list: Activity[]) => mergeActivity(list).length
    expect(kinds([act('state', 1), act('owner', 2)])).toBe(2)
    expect(kinds([act('state', 1), act('owner', 1, 'Bob')])).toBe(2)
    expect(kinds([act('state', 1), act('note', 1)])).toBe(2)
    expect(kinds([act('change', 1), act('state', 1)])).toBe(2)
  })
})

test('byDay splits at midnight, the latest day first', () => {
  const days = byDay(mergeActivity([act('created', -11 * 60), act('note', 0), act('note', 1)]))
  expect(days.map(d => d.entries.length)).toEqual([2, 1])
  expect(days[0]?.day).toBe(new Date(2026, 11, 12).getTime())
})

describe('handedBy', () => {
  test('whoever last made the owner the owner, not when they took it', () => {
    const list = [act('owner', 0, 'Ada', { to: '@user' }), act('owner', 1, 'Bob', { to: '@user' })]
    expect(handedBy(list, '@user')).toBe('Bob')
    expect(handedBy([act('owner', 0, 'Ada', { to: 'Ada' })], 'Ada')).toBeUndefined()
    expect(handedBy([act('created', 0)], 'Ada')).toBeUndefined()
  })
})

describe('took', () => {
  const task = (startedAt?: number, endedAt?: number) => ({ startedAt, endedAt }) as unknown as Task
  test.each([
    [undefined, undefined, 0, undefined],
    [0, undefined, 30_000, { n: 1, unit: 'minute' }],
    [0, undefined, 5 * 60 * M, { n: 5, unit: 'hour' }],
    [0, undefined, 5 * 24 * 60 * M, { n: 5, unit: 'day' }],
    [0, 2 * 60 * M, 9 * 24 * 60 * M, { n: 2, unit: 'hour' }],
  ])('from %s to %s at %s', (start, end, now, want) => {
    expect(took(task(start, end), now)).toEqual(want)
  })
})

test('outputs: the task link first, then the messages newest first, a path once', () => {
  const message = (id: number, time: number, link?: string): Message => ({
    id,
    time,
    kind: 'done',
    replies: [],
    choices: [],
    ...(link ? { link } : {}),
  })
  expect(
    outputs('file:/a.md', [
      message(1, 1, 'file:/b.md'),
      message(2, 2, 'file:/c.md'),
      message(3, 3, 'file:/a.md'),
      message(4, 4, 'project:/p'),
      message(5, 5),
    ]),
  ).toEqual([
    { path: '/a.md', from: { kind: 'task' } },
    { path: '/c.md', from: { kind: 'message', id: 2 } },
    { path: '/b.md', from: { kind: 'message', id: 1 } },
  ])
})
