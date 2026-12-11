import { expect, test } from 'vitest'
import { type Caller, FOREGROUND_METHOD, PROCESSES_METHOD, type Shell } from './herdr'
import { classifyForeground, describeShell, formatCommand, isNoisyTitle, probeShells } from './shells'

test('classifyForeground uses shellPid to separate idle shells from running commands and subshells', () => {
  expect(
    classifyForeground({
      shellPid: 100,
      processes: [{ pid: 100, name: 'zsh', argv: ['-zsh'] }],
    }),
  ).toEqual({ state: 'idle', shell: 'zsh' })

  expect(
    classifyForeground({
      shellPid: 100,
      processes: [],
    }),
  ).toEqual({ state: 'idle' })

  // A nested subshell has a different PID than shellPid, so it counts as running.
  expect(
    classifyForeground({
      shellPid: 100,
      processes: [
        { pid: 100, name: 'zsh', argv: ['-zsh'] },
        { pid: 220, name: 'zsh', argv: ['zsh', '-c', 'sleep 60'] },
      ],
    }),
  ).toEqual({ state: 'running', command: 'zsh -c sleep 60' })
})

test('classifyForeground falls back to shell binary detection when shellPid is null', () => {
  // Missing shellPid with empty process list cannot prove idle -> unknown.
  expect(classifyForeground({ shellPid: null, processes: [] })).toEqual({ state: 'unknown' })

  expect(
    classifyForeground({
      shellPid: null,
      processes: [
        { pid: 1, name: 'pwsh.exe', argv: ['C:\\Program Files\\PowerShell\\pwsh.exe', '-NoProfile'] },
      ],
    }),
  ).toEqual({ state: 'idle', shell: 'pwsh' })

  expect(
    classifyForeground({
      shellPid: null,
      processes: [{ pid: 2, name: 'bash', argv: ['bash', '-c', 'npm run watch'] }],
    }),
  ).toEqual({ state: 'running', command: 'bash -c npm run watch' })

  // Combined short flags and positional script arguments are running, not idle.
  expect(
    classifyForeground({
      shellPid: null,
      processes: [{ pid: 4, name: 'bash', argv: ['bash', '-lc', 'npm run dev'] }],
    }),
  ).toEqual({ state: 'running', command: 'bash -lc npm run dev' })

  expect(
    classifyForeground({
      shellPid: null,
      processes: [{ pid: 5, name: 'bash', argv: ['bash', './deploy.sh'] }],
    }),
  ).toEqual({ state: 'running', command: 'bash ./deploy.sh' })

  expect(
    classifyForeground({
      shellPid: null,
      processes: [{ pid: 6, name: 'sh', argv: null, cmdline: 'sh build.sh' }],
    }),
  ).toEqual({ state: 'running', command: 'sh build.sh' })

  expect(
    classifyForeground({
      shellPid: null,
      processes: [
        { pid: 1, name: 'zsh', argv: ['-zsh'] },
        { pid: 3, name: 'cargo', argv: ['/Users/u/.cargo/bin/cargo', 'watch', '-x', 'test'] },
      ],
    }),
  ).toEqual({ state: 'running', command: 'cargo watch -x test' })
})

test('formatCommand shortens runtime wrapper paths and falls back to cmdline/name', () => {
  expect(
    formatCommand([
      {
        pid: 10,
        name: 'node',
        argv: ['/opt/homebrew/bin/node', '/Users/u/app/node_modules/.bin/vite', '--port', '5173'],
      },
    ]),
  ).toBe('vite --port 5173')

  expect(
    formatCommand([{ pid: 11, name: 'python3', argv: null, cmdline: '/usr/bin/python3 -m http.server' }]),
  ).toBe('python3 -m http.server')

  expect(formatCommand([{ pid: 12, name: 'htop', argv: null, cmdline: null }])).toBe('htop')
})

test('isNoisyTitle recognizes host:path, bare cwd, tildified path and bare shell titles', () => {
  expect(isNoisyTitle('bencode@Weis-MacBook-Pro:~/work/Isbell', '/Users/bencode/work/Isbell')).toBe(true)
  expect(isNoisyTitle('~/work/Isbell', '/Users/bencode/work/Isbell')).toBe(true)
  expect(isNoisyTitle('/Users/bencode/work/Isbell', '/Users/bencode/work/Isbell')).toBe(true)
  expect(isNoisyTitle('Isbell', '/Users/bencode/work/Isbell')).toBe(true)
  expect(isNoisyTitle('zsh', '/Users/bencode/work/Isbell')).toBe(true)
  expect(isNoisyTitle('deploy logs', '/Users/bencode/work/Isbell')).toBe(false)
})

test('describeShell follows priority: label > running command > subDir > clean title > shell', () => {
  const base: Shell = {
    mid: 'm',
    paneId: 'w1:p5',
    cwd: '/Users/bencode/work/Isbell',
    title: 'bencode@Weis-MacBook-Pro:~/work/Isbell',
  }

  // Idle at project root with noisy title -> falls back to shell name.
  const idle = describeShell(base, '/Users/bencode/work/Isbell', undefined, { state: 'idle', shell: 'zsh' })
  expect(idle.primary).toBe('zsh')
  expect(idle.mono).toBe(true)
  expect(idle.subDir).toBeUndefined()

  // Running command in a subdirectory shows command as primary and subdir as badge.
  const running = describeShell(
    { ...base, cwd: '/Users/bencode/work/Isbell/web' },
    '/Users/bencode/work/Isbell',
    'feat/shells',
    { state: 'running', command: 'pnpm dev' },
  )
  expect(running.primary).toBe('pnpm dev')
  expect(running.mono).toBe(true)
  expect(running.subDir).toBe('web/')
  expect(running.branch).toBe('feat/shells')

  // Custom label wins over running command.
  const labeled = describeShell({ ...base, label: 'API server' }, '/Users/bencode/work/Isbell', undefined, {
    state: 'running',
    command: 'cargo run',
  })
  expect(labeled.primary).toBe('API server')
  expect(labeled.mono).toBe(false)

  // Idle in subdirectory with exited agent shows subdir as primary and exitedAgent badge.
  const exited = describeShell(
    { ...base, cwd: '/Users/bencode/work/Isbell/web', ran: { agent: 'claude', id: 's1' } },
    '/Users/bencode/work/Isbell',
    undefined,
    { state: 'idle', shell: 'zsh' },
  )
  expect(exited.primary).toBe('web/')
  expect(exited.subDir).toBeUndefined()
  expect(exited.exitedAgent).toBe('Claude')
  expect(exited.words).toContain('claude')
})

test('probeShells uses batch foreground RPC when supported and falls back to paneProcesses otherwise', async () => {
  const calls: string[] = []
  const batchCaller: Caller = async (_mid, m) => {
    calls.push(m)
    return {
      panes: {
        p1: { shell_pid: 10, processes: [{ pid: 10, name: 'zsh', argv: ['-zsh'] }] },
        p2: {
          shell_pid: 20,
          processes: [
            { pid: 20, name: 'zsh', argv: ['-zsh'] },
            { pid: 21, name: 'vite', argv: ['vite'] },
          ],
        },
      },
    }
  }
  const res = await probeShells(batchCaller, 'm', ['p1', 'p2'], [FOREGROUND_METHOD, PROCESSES_METHOD])
  expect(calls).toEqual([FOREGROUND_METHOD])
  expect(res).toEqual({
    p1: { state: 'idle', shell: 'zsh' },
    p2: { state: 'running', command: 'vite' },
  })

  // Legacy gateway fallback: calls isbell.pane.processes per pane and skips failures.
  const legacyCalls: string[] = []
  const legacyCaller: Caller = async (_mid, m, p) => {
    legacyCalls.push(m)
    const { pane_id } = p as { pane_id: string }
    if (pane_id === 'p2') throw new Error('gone')
    return { processes: [{ pid: 1, name: 'zsh', argv: ['-zsh'], started: 1 }] }
  }
  const legacy = await probeShells(legacyCaller, 'm', ['p1', 'p2'], [PROCESSES_METHOD])
  expect(legacyCalls).toEqual([PROCESSES_METHOD, PROCESSES_METHOD])
  expect(legacy).toEqual({ p1: { state: 'idle', shell: 'zsh' } })

  // Neither capability advertised -> returns empty (all unknown).
  expect(await probeShells(legacyCaller, 'm', ['p1'], [])).toEqual({})
})
