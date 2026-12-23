import { expect, test } from 'vitest'
import { noteOf } from './agent-note'

test("what the hook reports is the turn's question, the tool it runs and the one it asks to run, and its mode", () => {
  expect(
    noteOf({
      agent: 'claude',
      tokens: {
        isbell_ask: 'review PR #90',
        isbell_tool: 'Bash',
        isbell_target: 'Run web unit tests',
        isbell_wait_tool: 'Write',
        isbell_wait_target: 'notes.txt',
        isbell_mode: 'plan',
      },
    }),
  ).toEqual({
    asked: 'review PR #90',
    doing: { tool: 'Bash', target: 'Run web unit tests' },
    asking: { tool: 'Write', target: 'notes.txt' },
    mode: 'plan',
    reported: { mode: 'plan' },
  })
})

test("the turn's question is read without the marks around pasted text, the last cut short", () => {
  const isbell_ask = '<pasted_content id="96b1"> see the logs </pasted_conte'
  expect(noteOf({ agent: 'claude', tokens: { isbell_ask } }).asked).toBe('see the logs')
})

test('cleared or empty reports, and the default mode, say nothing but the mode the footer shows', () => {
  expect(
    noteOf({
      agent: 'claude',
      tokens: { isbell_ask: '', isbell_tool: null, isbell_target: 'x', isbell_mode: 'default' },
    }),
  ).toEqual({ reported: { mode: 'normal' } })
  expect(noteOf({ agent: 'claude', tokens: { isbell_tool: 'ToolSearch' } })).toEqual({
    doing: { tool: 'ToolSearch' },
  })
  expect(noteOf({ agent: 'claude', tokens: null })).toEqual({})
})

test("what pi's extension reports of its settings is read for pi alone", () => {
  const tokens = { isbell_agent: 'pi', isbell_model: 'deepseek-v4.1-flash', isbell_effort: 'low' }
  expect(noteOf({ agent: 'pi', tokens }).reported).toEqual({ model: 'deepseek-v4.1-flash', effort: 'low' })
  expect(noteOf({ agent: 'codex', tokens }).reported).toBeUndefined()
})

test("what Claude's hook left in a pane says nothing of another agent started there", () => {
  expect(noteOf({ agent: 'codex', tokens: { isbell_ask: 'old question', isbell_tool: 'Bash' } })).toEqual({})
})

test("Codex's reports, its session among them, are read for Codex, and not for Claude Code started in its pane after it", () => {
  const tokens = {
    isbell_agent: 'codex',
    isbell_ask: 'fix the build',
    isbell_tool: 'Edit',
    isbell_target: 'main.rs',
    isbell_session: 'thread-1',
  }
  expect(noteOf({ agent: 'codex', tokens })).toEqual({
    asked: 'fix the build',
    doing: { tool: 'Edit', target: 'main.rs' },
    session: 'thread-1',
  })
  expect(noteOf({ agent: 'claude', tokens })).toEqual({})
})

test('the terminal title is the task, unless it only names the agent, the command that started it, or its directory', () => {
  const title = (agent: string, title: string) =>
    noteOf({ agent, cwd: '/Users/me/work/Isbell', terminal_title_stripped: title }).title
  expect(title('claude', 'Baton PR #90')).toBe('Baton PR #90')
  expect(title('codex', '切换到新方案 | Isbell')).toBe('切换到新方案')
  expect(title('claude', 'Claude Code')).toBeUndefined()
  expect(title('codex', 'codex')).toBeUndefined()
  expect(title('codex', 'codex --no-daemon | Isbell')).toBeUndefined()
  expect(title('codex', 'codex fixes the build | Isbell')).toBe('codex fixes the build')
  expect(title('agy', 'agy --conversation 7f8d5dd3-07ec-432c-8eed-29d79a1b2c3d')).toBeUndefined()
  expect(title('agy', 'agy --resume fix the build')).toBe('agy --resume fix the build')
  expect(title('codex', 'Isbell')).toBeUndefined()
  expect(title('pi', 'π - Isbell')).toBeUndefined()
  expect(title('pi', 'π - /var/folders/6b/w6bfz8hd/T/tmp.x1')).toBeUndefined()
  expect(title('pi', '/var/folders/6b/w6bfz8hd/T/tmp.x1')).toBeUndefined()
  expect(title('claude', '/review the diff')).toBe('/review the diff')
  expect(title('claude', ' ')).toBeUndefined()
})

test("herdr's session stands in for one the hook has not reported, for the agent in the pane alone", () => {
  const id = '66a3ee45-fe22-43be-874b-0bc10ff867e2'
  expect(noteOf({ agent: 'claude', agent_session: { agent: 'claude', kind: 'id', value: id } })).toEqual({
    session: id,
  })
  const file = `/h/.pi/agent/sessions/--w--/2026-11-01T03-29-35-314Z_${id}.jsonl`
  expect(noteOf({ agent: 'pi', agent_session: { agent: 'pi', kind: 'path', value: file } })).toEqual({
    session: id,
    file,
  })
  expect(noteOf({ agent: 'codex', agent_session: { agent: 'pi', kind: 'path', value: file } })).toEqual({})
  const tokens = { isbell_agent: 'claude', isbell_session: 'reported' }
  expect(
    noteOf({ agent: 'claude', tokens, agent_session: { agent: 'claude', kind: 'id', value: id } }),
  ).toEqual({
    session: 'reported',
  })
})
