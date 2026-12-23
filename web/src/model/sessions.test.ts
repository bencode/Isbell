import { expect, test } from 'vitest'
import { typedPath } from './files/uploads'
import {
  byPeriod,
  codexRecordFor,
  keptElsewhere,
  matches,
  mergeMonths,
  mergeRecent,
  parseMonth,
  parseRecent,
  parseRoots,
  recordSources,
  resumeArgs,
  saidOf,
  sessionName,
  within,
} from './sessions'

const session = { agent: 'claude', id: 's1', cwd: '/srv/a', first: 'fix it', started: 1 }

test('records the hook left half written, or of another shape, are passed over', () => {
  expect(
    parseRoots('{"/srv/a": {"key": "srv-a-1", "updated": 2}, "rel": {"key": "x", "updated": 1},'),
  ).toEqual({})
  expect(
    parseRoots(
      '{"/srv/a": {"key": "srv-a-1", "updated": 2}, "rel": {"key": "x", "updated": 1}, "/b": {"key": ""}}',
    ),
  ).toEqual({ '/srv/a': { key: 'srv-a-1', updated: 2 } })
  const recent = [
    { ...session, last: 'and test', updated: 3 },
    { ...session, id: 's2' },
  ]
  expect(parseRecent(JSON.stringify(recent))).toEqual([recent[0]])
  expect(parseRecent('{}')).toEqual([])
  const titled = [
    { ...recent[0], title: 'fix-login' },
    { ...recent[0], id: 's3', title: 3 },
  ]
  expect(parseRecent(JSON.stringify(titled))).toEqual([titled[0]])
})

test("a session is named by its terminal's title where that names a task, and found by the name shown", () => {
  const titled = { ...session, title: 'fix-login' }
  const command = { ...session, agent: 'codex', title: 'codex --no-daemon | a' }
  expect(sessionName(titled)).toBe('fix-login')
  expect(sessionName(command)).toBe('fix it')
  expect(matches(titled, 'login')).toBe(true)
  expect(matches(command, 'daemon')).toBe(false)
})

test("what was asked reads without an agent's markup, and paths by their file", () => {
  expect(saidOf('fix the login')).toEqual({ text: 'fix the login' })
  expect(saidOf('[voice call ended] Back to text: reply as usual.')).toEqual({ text: '', mark: 'voiceEnded' })
  expect(saidOf('<agent-message from="ab03"> [Subagent handoff] done</agent-message>')).toEqual({
    mark: 'agentMessage',
    text: '[Subagent handoff] done',
  })
  expect(saidOf('[Image #1]再启动一个')).toEqual({ text: '再启动一个' })
  expect(saidOf('[Image #1] [Image #2]')).toEqual({ text: '', mark: 'image' })
  for (const file of ['截屏 2026 (1).png', 'a.png'])
    for (const dir of [
      '/tmp/isbell-uploads/0f1e2d3c',
      'C:/Users/me/AppData/Local/Temp/isbell-uploads/0f1e2d3c',
    ])
      expect(saidOf(`看看 ${typedPath(`${dir}/${file}`)} 这个`)).toEqual({ text: `看看 ${file} 这个` })
  for (const [text, said] of [
    ['对了, /var/folders/6b/T/isbell-uploads/image.png 这个按钮', '对了, image.png 这个按钮'],
    ['read ~/.isbell/hooks/agent-hook.sh.', 'read agent-hook.sh.'],
    ['/Users/me/work/文档/计划.md，看下', '计划.md，看下'],
    ['C:\\Users\\me\\Desktop\\shot.png 看看', 'shot.png 看看'],
    ['see C:/work/Isbell/web/app.ts', 'see app.ts'],
  ])
    expect(saidOf(text as string)).toEqual({ text: said })
  for (const plain of [
    'see https://github.com/bencode/Isbell/pull/12',
    'edit web/src/model/sessions.ts',
    'edit web\\src\\model\\sessions.ts',
    'see src/model and /tmp/x',
    '[达芬奇派活] 部署 Isbell Web',
    '[x] done',
    '[1] as noted',
  ])
    expect(saidOf(plain)).toEqual({ text: plain })
})

test("another agent's message is told by who sent it and what it says, even cut short", () => {
  const head = '[agent-talk] From: 沈括 · To: Ada (that is you)'
  const sent = 'Sent through herdr by another agent on this machine.'
  const from = '沈括'
  expect(saidOf(`${head}\n${sent}\n\n核对四个停靠点\n\nNo reply is asked for.`)).toEqual({
    from,
    text: '核对四个停靠点',
  })
  // As the hook records it, on one line.
  expect(saidOf(`${head} ${sent} check /srv/a/docs/plan.md No reply is asked for.`)).toEqual({
    from,
    text: 'check plan.md',
  })
  for (const cut of ['', ' Sent thr', ` ${sent}`]) expect(saidOf(head + cut)).toEqual({ from, text: '' })
  expect(saidOf('[agent-talk] From: wF:p1 · To: two words (that is you) hi')).toEqual({
    from: 'wF:p1',
    text: 'hi',
  })
  for (const plain of ['Is a skill named agent-talk there?', '[agent-talk] is what?', 'From: a · To: b'])
    expect(saidOf(plain)).toEqual({ text: plain })
})

test('what was asked is read without the marks around pasted text, even with the last cut short', () => {
  const read = (first: string) => parseMonth(JSON.stringify({ ...session, first }))[0]?.first
  expect(read('<pasted_content id="96b1"> add a batch action </pasted_content id="96b1">')).toBe(
    'add a batch action',
  )
  expect(read('<pasted_content id="96b1"> see the logs and </pasted_conte')).toBe('see the logs and')
  expect(read('is a < b true')).toBe('is a < b true')
})

test("a month's sessions are read line by line, the latest first", () => {
  const lines = [
    JSON.stringify(session),
    '{"agent": "codex", "id"',
    JSON.stringify({ ...session, id: 's2', started: 5 }),
  ]
  expect(parseMonth(`${lines.join('\n')}\n`).map(s => s.id)).toEqual(['s2', 's1'])
})

test('the command a session was started with is read, and a record with any other is passed over', () => {
  const launched = { ...session, launch: 'cc_glm && claude' }
  const lines = [launched, { ...session, id: 's2', launch: 3 }].map(s => JSON.stringify(s))
  expect(parseMonth(lines.join('\n'))).toEqual([launched])
})

test('Claude Code, Codex, pi and agy resume a session by its id; other agents are not resumed', () => {
  expect(resumeArgs('claude', 'id1')).toEqual(['--resume', 'id1'])
  expect(resumeArgs('codex', 'id1')).toEqual(['resume', 'id1'])
  expect(resumeArgs('pi', 'id1')).toEqual(['--tui-mode', 'regular', '--session', 'id1'])
  expect(resumeArgs('agy', 'id1')).toEqual(['--resume', 'id1'])
  expect(resumeArgs('gemini', 'id1')).toBeUndefined()
  expect(resumeArgs('toString', 'id1')).toBeUndefined()
})

test("a session kept outside its agent's own place may not resume, unless its command is known", () => {
  expect(keptElsewhere(session)).toBe(false)
  expect(keptElsewhere({ ...session, transcript: '/Users/u/.claude/projects/-srv-a/s1.jsonl' })).toBe(false)
  expect(
    keptElsewhere({
      ...session,
      agent: 'agy',
      transcript: '/Users/u/.gemini/antigravity-cli/brain/id1/.system_generated/logs/transcript_full.jsonl',
    }),
  ).toBe(false)
  expect(
    keptElsewhere({
      ...session,
      agent: 'agy',
      transcript: '/Users/u/.other-agy/brain/id1/.system_generated/logs/transcript_full.jsonl',
    }),
  ).toBe(true)
  const elsewhere = {
    ...session,
    transcript: '/Users/u/.rec/claude/accounts/1/config/projects/-srv-a/s1.jsonl',
  }
  expect(keptElsewhere(elsewhere)).toBe(true)
  expect(keptElsewhere({ ...elsewhere, launch: 'reclaude' })).toBe(false)
})

test("a project's records are its own, below it, its worktrees', and its repository's that ran in it", () => {
  const roots = {
    '/w/app': { key: 'app', updated: 1 },
    '/w/app/tools': { key: 'tools', updated: 1 },
    '/w/app.worktrees/fix': { key: 'fix', updated: 1 },
    '/w/apple': { key: 'apple', updated: 1 },
    '/w': { key: 'w', updated: 1 },
  }
  expect(recordSources(roots, '/w/app', ['/w/app.worktrees/fix'])).toEqual([
    { key: 'app' },
    { key: 'tools' },
    { key: 'fix' },
    { key: 'w', only: '/w/app' },
  ])
  const above = { key: 'w', only: '/w/app' }
  expect([within(above, '/w/app/web'), within(above, '/w/apple'), within({ key: 'app' }, '/x')]).toEqual([
    true,
    false,
    true,
  ])
})

test('sessions from several places are one list, each once as last updated, the last active first', () => {
  const a = { ...session, last: 'a', updated: 5 }
  const merged = mergeRecent([
    [a, { ...session, id: 's2', last: 'b', updated: 7 }],
    [{ ...a, last: 'older', updated: 3 }],
  ])
  expect(merged.map(s => [s.id, s.last])).toEqual([
    ['s2', 'b'],
    ['s1', 'a'],
  ])
  const months = mergeMonths(
    [[session, { ...session, id: 's3', started: 9 }], [session]],
    new Set(['claude/s3']),
  )
  expect(months.map(s => s.id)).toEqual(['s1'])
})

test('a codex pane runs the session last active in its directory since it started, not one another pane runs', () => {
  const at = (id: string, cwd: string, updated: number, agent = 'codex') => ({
    agent,
    id,
    cwd,
    first: 'x',
    last: 'x',
    started: 1,
    updated,
  })
  const latest = [
    at('before', '/srv/a', 90),
    at('elsewhere', '/srv/b', 300),
    at('claude', '/srv/a', 300, 'claude'),
    at('taken', '/srv/a', 250),
    at('older', '/srv/a', 150),
    at('newer', '/srv/a', 200),
  ]
  expect(codexRecordFor(latest, '/srv/a', 100, new Set(['taken']))).toBe('newer')
  expect(codexRecordFor(latest, '/srv/a', 260, new Set())).toBeUndefined()
})

test('sessions fall in today, yesterday, the rest of the week from Monday, then their month', () => {
  // A Wednesday.
  const now = new Date(2026, 10, 11, 10).getTime()
  const at = [
    new Date(2026, 10, 11, 9),
    new Date(2026, 10, 10, 20),
    new Date(2026, 10, 9, 8),
    new Date(2026, 10, 8, 23),
    new Date(2026, 10, 2, 9),
    new Date(2026, 9, 28, 9),
  ].map(d => d.getTime())
  expect(byPeriod(at, t => t, now).map(run => [run.period, run.items.length])).toEqual([
    [{ kind: 'today' }, 1],
    [{ kind: 'yesterday' }, 1],
    [{ kind: 'week' }, 1],
    [{ kind: 'month', year: 2026, month: 10 }, 2],
    [{ kind: 'month', year: 2026, month: 9 }, 1],
  ])
})

test("a Windows machine's records and roots are read with its paths in the web's form", () => {
  const roots = parseRoots(JSON.stringify({ 'C:\\Users\\me\\app': { key: 'k', updated: 1 } }))
  expect(Object.keys(roots)).toEqual(['C:/Users/me/app'])
  const record = { ...session, cwd: 'C:\\w\\a', last: 'x', updated: 2, transcript: 'C:\\t\\s.jsonl' }
  expect(parseRecent(JSON.stringify([record]))[0]).toMatchObject({
    cwd: 'C:/w/a',
    transcript: 'C:/t/s.jsonl',
  })
  expect(parseMonth(JSON.stringify({ ...session, cwd: 'C:\\w' }))[0]?.cwd).toBe('C:/w')
  expect(parseRecent(JSON.stringify([{ ...record, cwd: '/srv/a\\b' }]))[0]?.cwd).toBe('/srv/a\\b')
})
