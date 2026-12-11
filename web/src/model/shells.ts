// Pure model for plain shells in a project: classifying foreground process activity (running vs
// idle vs unknown), cleaning noisy terminal titles, deriving display rows, and probing machines
// through `isbell.pane.foreground` with automatic fallback to `isbell.pane.processes`.

import { relative, trimSlash } from './files/paths'
import {
  type Caller,
  FOREGROUND_METHOD,
  type PaneForeground,
  type PaneForegroundProcess,
  PROCESSES_METHOD,
  paneForeground,
  paneProcesses,
  type Shell,
} from './herdr'

export type ShellActivity =
  | { state: 'running'; command: string }
  | { state: 'idle'; shell?: string }
  | { state: 'unknown' }

export type ShellDisplay = {
  shell: Shell
  activity: ShellActivity
  /** Primary display text: custom label > running command > relative sub-dir > clean title > shell name. */
  primary: string
  /** Render primary in monospace (commands, paths, shell binaries). */
  mono: boolean
  /** Display name of an agent that previously ran in this pane and exited. */
  exitedAgent?: string
  /** Worktree branch when outside the main repository directory. */
  branch?: string
  /** Relative sub-directory badge when `primary` already holds a label or running command. */
  subDir?: string
  /** Full hover tooltip with original title, command, directory and pane id. */
  tooltip: string
  /** Lowercased search haystack across label, command, path, branch, exited agent, paneId and title. */
  words: string
}

const AGENT_LABELS: Readonly<Record<string, string>> = {
  claude: 'Claude',
  codex: 'Codex',
  pi: 'pi',
  agy: 'agy',
}

/** Interactive shell binaries recognized on Unix and Windows when `shellPid` is unavailable. */
const SHELL_BINARIES = new Set([
  'sh',
  'bash',
  'zsh',
  'fish',
  'dash',
  'ksh',
  'tcsh',
  'csh',
  'nu',
  'elvish',
  'pwsh',
  'powershell',
  'cmd',
])

/** Long/Windows shell flags indicating the shell is executing a command or script. */
const SHELL_EXEC_FLAGS = new Set([
  '-c',
  '/c',
  '-command',
  '-encodedcommand',
  '-e',
  '--command',
  '-file',
  '-f',
  '/k',
])

/** Combined POSIX short flags executing a command string (e.g. `-lc`, `-xc`, `-ic`). */
const SHELL_SHORT_EXEC_FLAG = /^-[a-z]*c[a-z]*$/

/** Script runtimes whose first path argument is more informative than the runtime binary itself. */
const RUNTIMES = new Set(['node', 'deno', 'bun', 'python', 'python3', 'ruby', 'perl'])

/** Default terminal title emitted by shells (`user@host:~/dir`). */
const HOST_PATH_TITLE = /^[^@\s]+@[^:\s]+:/

const LEGACY_PROBE_CONCURRENCY = 6

/** Strips directory prefix, leading login-shell `-`, and trailing `.exe` for binary matching. */
function cleanBinary(raw: string): string {
  const base = raw.split(/[\\/]/).pop() ?? raw
  return base.replace(/^-+/, '').replace(/\.exe$/i, '')
}

function processArgs(proc: PaneForegroundProcess): string[] {
  if (proc.argv && proc.argv.length > 0) return proc.argv.slice(1).filter(Boolean)
  const cmdline = proc.cmdline?.trim()
  if (!cmdline) return []
  return cmdline.split(/\s+/).slice(1).filter(Boolean)
}

function isIdleShellProcess(proc: PaneForegroundProcess): boolean {
  const bin = cleanBinary(proc.name).toLowerCase()
  if (!SHELL_BINARIES.has(bin)) return false
  const args = processArgs(proc)
  return !args.some(arg => {
    const lower = arg.toLowerCase()
    if (SHELL_EXEC_FLAGS.has(lower)) return true
    if (SHELL_SHORT_EXEC_FLAG.test(arg)) return true
    // Positional argument (e.g. `bash ./deploy.sh`, `pwsh script.ps1`) runs a script, not an idle prompt.
    if (!arg.startsWith('-') && !arg.startsWith('/')) return true
    return false
  })
}

function looksLikePath(arg: string): boolean {
  return arg.includes('/') || arg.includes('\\')
}

/** Formats a concise single-line command from a pane's foreground processes. */
export function formatCommand(processes: readonly PaneForegroundProcess[]): string {
  // Prefer a process with argv (most informative); among multiple, the first non-shell foreground
  // process is usually the user-facing wrapper (e.g. `pnpm dev`, `cargo watch`) rather than a deep child.
  const picked = processes.find(p => p.argv && p.argv.length > 0) ?? processes[0]
  if (!picked) return ''
  const argv = picked.argv?.filter(Boolean)
  if (argv && argv.length > 0) {
    const bin = cleanBinary(argv[0] ?? picked.name)
    const rest = argv.slice(1)
    if (RUNTIMES.has(bin.toLowerCase()) && rest[0] && looksLikePath(rest[0])) {
      const script = cleanBinary(rest[0])
      return [script, ...rest.slice(1)].join(' ').trim() || bin
    }
    return [bin, ...rest].join(' ').trim()
  }
  const cmdline = picked.cmdline?.trim()
  if (cmdline) {
    const parts = cmdline.split(/\s+/)
    const bin = cleanBinary(parts[0] ?? picked.name)
    return [bin, ...parts.slice(1)].join(' ').trim()
  }
  return cleanBinary(picked.name) || picked.name
}

/** Classifies a pane's foreground snapshot into running, idle, or unknown. */
export function classifyForeground(info: PaneForeground): ShellActivity {
  if (info.shellPid != null) {
    const active = info.processes.filter(p => p.pid !== info.shellPid)
    if (active.length === 0) {
      const own = info.processes.find(p => p.pid === info.shellPid)
      const shell = own ? cleanBinary(own.name) : undefined
      return { state: 'idle', ...(shell ? { shell } : {}) }
    }
    return { state: 'running', command: formatCommand(active) }
  }
  if (info.processes.length === 0) return { state: 'unknown' }
  const active = info.processes.filter(p => !isIdleShellProcess(p))
  if (active.length === 0) {
    const own = info.processes[0]
    const shell = own ? cleanBinary(own.name) : undefined
    return { state: 'idle', ...(shell ? { shell } : {}) }
  }
  return { state: 'running', command: formatCommand(active) }
}

/** Whether a shell's terminal title is redundant noise (host:path, bare cwd, or bare shell name). */
export function isNoisyTitle(title: string, cwd: string, shellName?: string): boolean {
  const trimmed = title.trim()
  if (!trimmed) return true
  if (HOST_PATH_TITLE.test(trimmed)) return true
  const normCwd = trimSlash(cwd)
  const lastSeg = normCwd.split('/').pop() ?? ''
  if (trimmed === normCwd || trimmed === cwd || (lastSeg && trimmed === lastSeg)) return true
  // Tildified home path (`~/work/Isbell` or `~`).
  if (trimmed === '~' || trimmed.startsWith('~/')) return true
  const lower = cleanBinary(trimmed).toLowerCase()
  if (SHELL_BINARIES.has(lower)) return true
  if (shellName && lower === shellName.toLowerCase()) return true
  return false
}

/** Builds a clean display model for a shell row in a project's Shells tray. */
export function describeShell(
  shell: Shell,
  projectPath: string,
  branch: string | undefined,
  activity: ShellActivity,
): ShellDisplay {
  const normCwd = trimSlash(shell.cwd)
  const rel = projectPath ? relative(trimSlash(projectPath), normCwd) : undefined
  const subDir = rel ? `${rel}/` : undefined
  const shellName = activity.state === 'idle' ? activity.shell : undefined

  let primary: string
  let mono: boolean
  let usedSubDir = false
  if (shell.label) {
    primary = shell.label
    mono = false
  } else if (activity.state === 'running' && activity.command) {
    primary = activity.command
    mono = true
  } else if (subDir) {
    primary = subDir
    mono = true
    usedSubDir = true
  } else if (shell.title && !isNoisyTitle(shell.title, normCwd, shellName)) {
    primary = shell.title
    mono = false
  } else {
    primary = shellName || 'shell'
    mono = true
  }

  const exitedAgent = shell.ran ? (AGENT_LABELS[shell.ran.agent] ?? shell.ran.agent) : undefined
  const badgeSubDir = !usedSubDir ? subDir : undefined
  const tooltipParts = [
    activity.state === 'running' ? activity.command : undefined,
    shell.label,
    shell.title,
    normCwd,
    shell.paneId,
  ].filter((part, i, arr): part is string => Boolean(part) && arr.indexOf(part) === i)

  const words = [
    shell.label ?? '',
    activity.state === 'running' ? activity.command : activity.state === 'idle' ? (activity.shell ?? '') : '',
    subDir ?? '',
    branch ?? '',
    exitedAgent ?? '',
    shell.ran?.agent ?? '',
    shell.paneId,
    shell.title ?? '',
    normCwd,
  ]
    .join('\n')
    .toLowerCase()

  return {
    shell,
    activity,
    primary,
    mono,
    ...(exitedAgent ? { exitedAgent } : {}),
    ...(branch ? { branch } : {}),
    ...(badgeSubDir ? { subDir: badgeSubDir } : {}),
    tooltip: tooltipParts.join('\n'),
    words,
  }
}

/** Runs async `work` over `items` with at most `limit` in flight at once. */
export async function runWithLimit<T, R>(
  items: readonly T[],
  limit: number,
  work: (item: T) => Promise<R>,
): Promise<PromiseSettledResult<R>[]> {
  const results = new Array<PromiseSettledResult<R>>(items.length)
  let next = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++
      const item = items[i] as T
      try {
        results[i] = { status: 'fulfilled', value: await work(item) }
      } catch (reason) {
        results[i] = { status: 'rejected', reason }
      }
    }
  })
  await Promise.all(workers)
  return results
}

/** Probes foreground activity for `paneIds` using batch `isbell.pane.foreground` when advertised,
 * falling back to bounded-concurrency `isbell.pane.processes` on older gateways. */
export async function probeShells(
  call: Caller,
  mid: string,
  paneIds: readonly string[],
  capsMethods: readonly string[],
): Promise<Record<string, ShellActivity>> {
  if (!paneIds.length) return {}
  const out: Record<string, ShellActivity> = {}
  if (capsMethods.includes(FOREGROUND_METHOD)) {
    const batch = await paneForeground(call, mid, [...paneIds])
    for (const [id, info] of Object.entries(batch)) {
      out[id] = classifyForeground(info)
    }
    return out
  }
  if (capsMethods.includes(PROCESSES_METHOD)) {
    const settled = await runWithLimit(paneIds, LEGACY_PROBE_CONCURRENCY, async paneId => {
      const processes = await paneProcesses(call, mid, paneId)
      return [paneId, classifyForeground({ shellPid: null, processes })] as const
    })
    for (const item of settled) {
      if (item.status === 'fulfilled') {
        const [id, activity] = item.value
        out[id] = activity
      }
    }
  }
  return out
}
