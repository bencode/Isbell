import { describe, expect, test } from 'vitest'
import { archiveLabel, archiveNames, parseArchive } from './archive'

// As `isbell goal archive 1` wrote it, shortened.
const written = {
  version: 1,
  archivedAt: 1797010099521,
  goals: [
    { id: 1, title: 'Pad port', outcome: 'Pad works', state: 'done', createdAt: 1, endedAt: 9 },
    { id: 2, parent: 1, title: 'Split view', outcome: 'split', state: 'done', createdAt: 2, endedAt: 8 },
  ],
  tasks: [
    {
      task: {
        id: 1,
        goal: 2,
        title: 'Split layout',
        owner: 'Gauss',
        state: 'done',
        createdAt: 3,
        endedAt: 5,
      },
      detail: {
        outcome: 'two panes',
        activity: [
          { at: 3, by: '@user', kind: 'created' },
          { at: 4, by: '@user', kind: 'note', text: 'looks good' },
          { at: 5, by: '@user', kind: 'state', from: 'todo', to: 'done' },
        ],
      },
    },
    { task: { id: 2, goal: 1, title: 'Keyboard', state: 'dropped', createdAt: 4, endedAt: 6 }, detail: {} },
  ],
}

describe('parseArchive', () => {
  test('reads what the CLI writes, details and activity too', () => {
    const a = parseArchive('2026-12-12-G1.json', JSON.stringify(written))
    expect(a?.archivedAt).toBe(1797010099521)
    expect(a?.goals.map(g => g.id)).toEqual([1, 2])
    expect(a?.tasks.map(t => [t.task.id, t.task.state, t.task.detailed])).toEqual([
      [1, 'done', false],
      [2, 'dropped', false],
    ])
    expect(a?.tasks[0]?.detail.outcome).toBe('two panes')
    expect(a?.tasks[0]?.detail.activity.map(x => x.kind)).toEqual(['created', 'note', 'state'])
    expect(a?.tasks[1]?.detail).toEqual({ activity: [], sessions: [] })
  })

  test('none for another version, a broken entry or no JSON', () => {
    expect(parseArchive('x.json', JSON.stringify({ ...written, version: 2 }))).toBeUndefined()
    expect(
      parseArchive('x.json', JSON.stringify({ ...written, tasks: [{ task: { id: 1 } }] })),
    ).toBeUndefined()
    expect(parseArchive('x.json', '{')).toBeUndefined()
  })

  test('an archive of tasks only has no goals', () => {
    const { goals: _, ...tasksOnly } = written
    expect(parseArchive('x.json', JSON.stringify(tasksOnly))?.goals).toEqual([])
  })
})

test('archiveNames: the JSON files, the newest first', () => {
  const entry = (name: string, kind = 'file') => ({ name, kind })
  expect(
    archiveNames([
      entry('2026-11-20-T1-T4.json'),
      entry('2026-12-11-G3.json'),
      entry('.2026-12-12-G9.json'),
      entry('notes.txt'),
      entry('2026-12-11-G3-2.json'),
      entry('old', 'dir'),
    ]),
  ).toEqual(['2026-12-11-G3.json', '2026-12-11-G3-2.json', '2026-11-20-T1-T4.json'])
})

describe('archiveLabel', () => {
  const a = parseArchive('2026-12-12-G1.json', JSON.stringify(written))
  test('by its top goal', () => {
    expect(a && archiveLabel(a, 'en').what).toBe('G1 Pad port')
    expect(a && archiveLabel(a, 'en').day).toBe('12/12')
  })
  test('by its tasks numbers', () => {
    expect(a && archiveLabel({ ...a, goals: [] }, 'en').what).toBe('T1–T2')
    expect(a && archiveLabel({ ...a, goals: [], tasks: a.tasks.slice(1) }, 'en').what).toBe('T2')
  })
})
