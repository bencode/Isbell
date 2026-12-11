import { expect, test } from 'vitest'
import { type Caller, codexStarted, panes } from './herdr'

test("a pane's codex is its native binary, or the script node runs", () => {
  const shell = { pid: 1, name: 'zsh', argv: ['-zsh'], started: 1 }
  expect(codexStarted([shell, { pid: 2, name: 'codex', argv: ['codex', '--no-daemon'], started: 5 }])).toBe(5)
  const node = { pid: 3, name: 'node', argv: ['node', '/usr/local/bin/codex', 'resume'], started: 7 }
  expect(codexStarted([shell, node])).toBe(7)
  expect(codexStarted([shell, { ...node, argv: ['node', '/srv/vite.js'] }])).toBeUndefined()
})

test('a shell keeps the session an agent last reported running in it; an agent gives its own', async () => {
  const listed = [
    { pane_id: 'p1', cwd: '/w', tokens: { isbell_agent: 'pi', isbell_session: 's1' } },
    { pane_id: 'p2', cwd: '/w', agent: 'pi', tokens: { isbell_agent: 'pi', isbell_session: 's2' } },
    { pane_id: 'p3', cwd: '/w', tokens: { isbell_agent: 'pi' } },
    { pane_id: 'p4', cwd: '/w', agent: 'claude' },
    // No hook in it: herdr's own report.
    {
      pane_id: 'p5',
      cwd: '/w',
      agent: 'claude',
      agent_session: { agent: 'claude', kind: 'id', value: 's5' },
    },
  ]
  const call: Caller = async () => ({ snapshot: { panes: listed } })
  const found = await panes(call, 'm')
  expect(found.shells).toEqual([
    { mid: 'm', paneId: 'p1', cwd: '/w', ran: { agent: 'pi', id: 's1' } },
    { mid: 'm', paneId: 'p3', cwd: '/w' },
  ])
  expect(found.runs).toEqual({ p2: { agent: 'pi', id: 's2' }, p5: { agent: 'claude', id: 's5' } })
})

test("an agent's pane gives its task, when its terminal's title names one", async () => {
  const titled = (pane_id: string, agent: string, terminal_title_stripped: string) => ({
    pane_id,
    agent,
    cwd: '/w/app',
    terminal_title_stripped,
  })
  const listed = [
    titled('p1', 'codex', 'Greet user | app'),
    titled('p2', 'claude', 'Claude Code'),
    titled('p3', 'pi', 'π - app'),
    { pane_id: 'p4', cwd: '/w/app', terminal_title_stripped: 'a shell' },
    // The title the user gave its pane comes first.
    { ...titled('p5', 'claude', 'Fix login'), label: 'Ship the login fix' },
    { ...titled('p6', 'claude', 'Claude Code'), label: ' ' },
  ]
  const call: Caller = async () => ({ snapshot: { panes: listed } })
  expect((await panes(call, 'm')).titles).toEqual({ p1: 'Greet user', p5: 'Ship the login fix' })
})

test('codex on Windows is codex.exe', () => {
  const exe = { pid: 4, name: 'codex.exe', argv: ['C:\\npm\\codex.exe'], started: 9 }
  expect(codexStarted([exe])).toBe(9)
})

test('a shell keeps the custom label the user gave its pane, trimmed', async () => {
  const listed = [
    { pane_id: 'p1', cwd: '/w', label: ' dev server ', terminal_title_stripped: 'u@h:/w' },
    { pane_id: 'p2', cwd: '/w', label: '   ', terminal_title_stripped: 'u@h:/w' },
  ]
  const call: Caller = async () => ({ snapshot: { panes: listed } })
  const found = await panes(call, 'm')
  expect(found.shells).toEqual([
    { mid: 'm', paneId: 'p1', cwd: '/w', label: 'dev server', title: 'u@h:/w' },
    { mid: 'm', paneId: 'p2', cwd: '/w', title: 'u@h:/w' },
  ])
})
