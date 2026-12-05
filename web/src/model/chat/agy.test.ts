import { expect, test } from 'vitest'
import { entriesOf, readsRecord, turnsOf } from './turns'

const read = (lines: unknown[]) => turnsOf(entriesOf('agy', lines))
const at = (s: number) => new Date(Date.UTC(2026, 11, 5, 15, 0, s)).toISOString()

test('agy is registered as a readable chat record', () => {
  expect(readsRecord('agy')).toBe(true)
})

test('agy turns: strips USER_REQUEST shell, unwraps JSON args, aligns GENERIC results, computes edits and duration', () => {
  const lines = [
    // Orphan GENERIC before any PLANNER_RESPONSE (e.g. tail-chunk read starting mid-turn) is ignored.
    { step_index: 0, source: 'MODEL', type: 'GENERIC', status: 'DONE', created_at: at(0), content: 'orphan' },
    {
      step_index: 1,
      source: 'USER_EXPLICIT',
      type: 'USER_INPUT',
      status: 'DONE',
      created_at: at(1),
      content:
        '<USER_REQUEST>\nFix the test in a.ts\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\nThe current local time is: 2026-12-05T23:00:01+08:00.\n</ADDITIONAL_METADATA>',
    },
    {
      step_index: 2,
      source: 'MODEL',
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      created_at: at(2),
      model: 'gemini-4-neon-high',
      thinking: 'Inspect the file first.\n',
      tool_calls: [
        { name: 'read_file', args: { Path: '"/w/a.ts"' } },
        { name: 'run_command', args: { CommandLine: '"pnpm test\\n--run"', WaitMsBeforeAsync: '5000' } },
      ],
    },
    {
      step_index: 3,
      source: 'MODEL',
      type: 'GENERIC',
      status: 'DONE',
      created_at: at(3),
      content:
        'Created At: 2026-12-05T23:00:02+08:00\nCompleted At: 2026-12-05T23:00:03+08:00\n1: export const x = 1',
    },
    {
      step_index: 4,
      source: 'MODEL',
      type: 'GENERIC',
      status: 'ERROR',
      error: 'exit status 1',
      created_at: at(4),
      content:
        'Created At: 2026-12-05T23:00:03+08:00\nCompleted At: 2026-12-05T23:00:04+08:00\nFAIL a.test.ts',
    },
    {
      step_index: 5,
      source: 'MODEL',
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      created_at: at(5),
      model: 'gemini-4-neon-high',
      tool_calls: [
        {
          name: 'edit_file',
          args: {
            Path: '"/w/a.ts"',
            Target: '"const x = 1\\nconst y = 2"',
            Replacement: '"const x = 2"',
          },
        },
        {
          name: 'write_file',
          args: {
            Path: '"/w/b.ts"',
            Content: '"line1\\nline2\\nline3"',
          },
        },
      ],
    },
    {
      step_index: 6,
      source: 'MODEL',
      type: 'GENERIC',
      status: 'DONE',
      created_at: at(6),
      content: 'Applied edit.',
    },
    {
      step_index: 7,
      source: 'MODEL',
      type: 'GENERIC',
      status: 'DONE',
      created_at: at(7),
      content: 'Created file.',
    },
    {
      step_index: 8,
      source: 'SYSTEM',
      type: 'SYSTEM_MESSAGE',
      status: 'DONE',
      created_at: at(8),
      content: 'internal notification',
    },
    {
      step_index: 9,
      source: 'MODEL',
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      created_at: at(11),
      model: 'gemini-4-neon-high',
      content: 'Fixed **a.ts**.',
    },
  ]

  const turns = read(lines)
  expect(turns).toHaveLength(1)
  const [turn] = turns
  expect(turn?.id).toBe('step 1')
  expect(turn?.you).toEqual({ text: 'Fix the test in a.ts', images: [], data: [] })
  expect(turn?.model).toBe('gemini-4-neon-high')
  expect(turn?.took).toBe(10_000)
  expect(turn?.items).toEqual([
    { kind: 'thinking', text: 'Inspect the file first.' },
    {
      kind: 'tool',
      id: '2:0',
      name: 'Read',
      target: '/w/a.ts',
      output: '1: export const x = 1',
      error: false,
      done: true,
    },
    {
      kind: 'tool',
      id: '2:1',
      name: 'Bash',
      target: 'pnpm test',
      output: 'FAIL a.test.ts',
      error: true,
      done: true,
    },
    {
      kind: 'tool',
      id: '5:0',
      name: 'Edit',
      target: '/w/a.ts',
      output: 'Applied edit.',
      error: false,
      edit: { add: 1, del: 2 },
      done: true,
    },
    {
      kind: 'tool',
      id: '5:1',
      name: 'Write',
      target: '/w/b.ts',
      output: 'Created file.',
      error: false,
      edit: { add: 3, del: 0 },
      done: true,
    },
    { kind: 'text', text: 'Fixed **a.ts**.' },
  ])
})

test('agy turns: multi-edit diff counts, truncated USER_REQUEST, in-flight tool, ERROR_MESSAGE, and CANCELED', () => {
  const lines = [
    {
      step_index: 0,
      source: 'USER_EXPLICIT',
      type: 'USER_INPUT',
      status: 'DONE',
      created_at: at(0),
      content: '<USER_REQUEST>\ntruncated long prompt without closing tag',
    },
    {
      step_index: 1,
      source: 'MODEL',
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      created_at: at(1),
      tool_calls: [
        {
          name: 'edit_file',
          args: {
            Path: '"/w/multi.ts"',
            Edits: JSON.stringify([
              { Target: 'a\nb', Replacement: 'c' },
              { Target: 'd', Replacement: 'e\nf' },
            ]),
          },
        },
        { name: 'search_web', args: { query: '"isbell agy"' } },
      ],
    },
    {
      step_index: 2,
      source: 'MODEL',
      type: 'GENERIC',
      status: 'DONE',
      created_at: at(2),
      content: 'Applied 2 edits.',
    },
    {
      step_index: 3,
      source: 'SYSTEM',
      type: 'ERROR_MESSAGE',
      status: 'DONE',
      created_at: at(3),
      error: 'API error: broken pipe',
    },
    {
      step_index: 4,
      source: 'MODEL',
      type: 'PLANNER_RESPONSE',
      status: 'CANCELED',
      created_at: at(4),
    },
  ]

  const [turn] = read(lines)
  expect(turn?.you?.text).toBe('truncated long prompt without closing tag')
  expect(turn?.items).toEqual([
    {
      kind: 'tool',
      id: '1:0',
      name: 'Edit',
      target: '/w/multi.ts',
      output: 'Applied 2 edits.',
      error: false,
      edit: { add: 3, del: 3 },
      done: true,
    },
    {
      kind: 'tool',
      id: '1:1',
      name: 'WebSearch',
      target: 'isbell agy',
      error: false,
      done: false,
    },
    { kind: 'note', note: 'failed', text: 'API error: broken pipe' },
    { kind: 'note', note: 'interrupted' },
  ])
})

test('agy turns: preserves literal </USER_REQUEST> inside prompt and omits zero-second duration', () => {
  const lines = [
    {
      step_index: 0,
      source: 'USER_EXPLICIT',
      type: 'USER_INPUT',
      status: 'DONE',
      created_at: at(5),
      content:
        '<USER_REQUEST>\nCheck </USER_REQUEST> handling in agy.ts\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\nnow\n</ADDITIONAL_METADATA>',
    },
    {
      step_index: 1,
      source: 'MODEL',
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      created_at: at(5),
      content: 'Looks good.',
    },
  ]
  const [turn] = read(lines)
  expect(turn?.you?.text).toBe('Check </USER_REQUEST> handling in agy.ts')
  expect(turn?.took).toBeUndefined()
})
