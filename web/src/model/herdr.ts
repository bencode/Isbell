// The gateway calls the web client makes: herdr's whitelisted methods, passed through, and
// Isbell's own `isbell.agent.start` and `.launch`, `isbell.pane.processes`, `isbell.pane.foreground`
// and `isbell.terminal`.

import { type AgentInfo, type AgentNote, noteOf, sessionOf, titleOf } from './agent-note'

export type Caller = (mid: string, m: string, p: unknown, timeoutMs: number) => Promise<unknown>

/** An agent's session, as the hook reports it to its pane. */
export type Run = { agent: string; id: string }

/** A pane without an agent: a plain shell. `label`: custom title from `pane.rename`. `ran`: the
 * session an agent last reported running in it, which outlives the agent there. */
export type Shell = {
  mid: string
  paneId: string
  cwd: string
  label?: string
  title?: string
  ran?: Run
}

export type Panes = {
  shells: Shell[]
  /** The task of each agent's pane, by pane id, where its terminal's title names one. */
  titles: Record<string, string>
  /** The session of each agent's pane, by pane id, where the hook reported one. */
  runs: Record<string, Run>
}

const HERDR_TIMEOUT_MS = 35_000
/** Starting an agent waits for it to come up and take the prompt. */
const START_TIMEOUT_MS = 150_000
const OPEN_TIMEOUT_MS = 50_000

const herdr = (call: Caller, mid: string, method: string, params: unknown) =>
  call(mid, 'herdr', { method, params }, HERDR_TIMEOUT_MS)

/** `label`: the title the user gave the pane (`pane.rename`). */
type PaneInfo = AgentInfo & { pane_id: string; foreground_cwd?: string | null; label?: string | null }

const runOf = (p: PaneInfo): Run | undefined => {
  const agent = p.tokens?.isbell_agent
  const id = p.tokens?.isbell_session
  return agent && id ? { agent, id } : undefined
}

const shellOf = (mid: string, p: PaneInfo): Shell[] => {
  const cwd = p.foreground_cwd ?? p.cwd
  if (p.agent || !cwd) return []
  const label = p.label?.trim() || undefined
  const title = p.terminal_title_stripped
  const ran = runOf(p)
  return [
    {
      mid,
      paneId: p.pane_id,
      cwd,
      ...(label ? { label } : {}),
      ...(title ? { title } : {}),
      ...(ran ? { ran } : {}),
    },
  ]
}

/** An agent's session: as its hook reported it, else as herdr made it out, as for the cards. */
const runIn = (p: PaneInfo): [string, Run][] => {
  const id = p.agent ? sessionOf(p) : undefined
  return p.agent && id ? [[p.pane_id, { agent: p.agent, id }]] : []
}

/** An agent's title: the one the user gave its pane, else the task its terminal names. */
const titleIn = (p: PaneInfo): [string, string][] => {
  const title =
    p.agent &&
    (p.label?.trim() ||
      titleOf({
        agent: p.agent,
        cwd: p.foreground_cwd ?? p.cwd ?? null,
        terminal_title_stripped: p.terminal_title_stripped ?? null,
      }))
  return title ? [[p.pane_id, title]] : []
}

export async function panes(call: Caller, mid: string): Promise<Panes> {
  const r = (await herdr(call, mid, 'session.snapshot', {})) as { snapshot?: { panes?: PaneInfo[] } }
  const all = r.snapshot?.panes ?? []
  return {
    shells: all.flatMap(p => shellOf(mid, p)),
    titles: Object.fromEntries(all.flatMap(titleIn)),
    runs: Object.fromEntries(all.flatMap(runIn)),
  }
}

/** Gives the pane the title `label`, or takes the one given away (null), back to its agent's. */
export async function renamePane(call: Caller, mid: string, paneId: string, label: string | null) {
  await herdr(call, mid, 'pane.rename', label ? { pane_id: paneId, label } : { pane_id: paneId })
}

/** What herdr knows of the agent besides its screen. */
export const agentNote = async (call: Caller, mid: string, paneId: string): Promise<AgentNote> =>
  noteOf(((await herdr(call, mid, 'agent.get', { target: paneId })) as { agent?: AgentInfo }).agent ?? {})

/** Reads the visible text currently rendered in an agent's terminal viewport. */
export async function agentScreenVisible(call: Caller, mid: string, paneId: string): Promise<string> {
  const res = (await herdr(call, mid, 'agent.read', {
    target: paneId,
    source: 'visible',
    format: 'text',
  })) as { read?: { text?: string } }
  return typeof res?.read?.text === 'string' ? res.read.text : ''
}

export const PROCESSES_METHOD = 'isbell.pane.processes'
export const FOREGROUND_METHOD = 'isbell.pane.foreground'

/** A process in a pane's foreground; `started` in Unix milliseconds. */
export type PaneProcess = { pid: number; name: string; argv: string[] | null; started: number | null }

export const paneProcesses = async (call: Caller, mid: string, paneId: string): Promise<PaneProcess[]> =>
  (
    (await call(mid, PROCESSES_METHOD, { pane_id: paneId }, HERDR_TIMEOUT_MS)) as {
      processes: PaneProcess[]
    }
  ).processes

export type PaneForegroundProcess = {
  pid: number
  name: string
  argv?: string[] | null
  cmdline?: string | null
}

export type PaneForeground = {
  shellPid: number | null
  processes: PaneForegroundProcess[]
}

/** Batch foreground process inspection across panes; panes that fail are omitted. */
export async function paneForeground(
  call: Caller,
  mid: string,
  paneIds: string[],
): Promise<Record<string, PaneForeground>> {
  if (!paneIds.length) return {}
  const res = (await call(mid, FOREGROUND_METHOD, { pane_ids: paneIds }, HERDR_TIMEOUT_MS)) as {
    panes?: Record<string, { shell_pid?: number | null; processes?: PaneForegroundProcess[] }>
  }
  const out: Record<string, PaneForeground> = {}
  for (const [id, info] of Object.entries(res.panes ?? {})) {
    out[id] = {
      shellPid: typeof info.shell_pid === 'number' ? info.shell_pid : null,
      processes: Array.isArray(info.processes) ? info.processes : [],
    }
  }
  return out
}

const CODEX = /(^|\/)codex(\.js|\.exe)?$/

/** When the pane's codex started: the native binary, or the script node runs. */
export const codexStarted = (processes: PaneProcess[]): number | undefined =>
  processes.find(
    p =>
      p.name === 'codex' ||
      p.name === 'codex.exe' ||
      [p.argv?.[0], p.argv?.[1]].some(arg => arg && CODEX.test(arg)),
  )?.started ?? undefined

export const prompt = (call: Caller, mid: string, paneId: string, text: string) =>
  herdr(call, mid, 'agent.prompt', { target: paneId, text })

export const sendKeys = (call: Caller, mid: string, paneId: string, keys: string[]) =>
  herdr(call, mid, 'agent.send_keys', { target: paneId, keys })

export const closePane = (call: Caller, mid: string, paneId: string) =>
  herdr(call, mid, 'pane.close', { pane_id: paneId })

export type Started = { name: string; paneId: string; promptError?: { code: string; msg: string } }

export const startAgent = async (
  call: Caller,
  mid: string,
  p: { cwd: string; kind: string; args?: string[]; prompt?: string },
): Promise<Started> => (await call(mid, 'isbell.agent.start', p, START_TIMEOUT_MS)) as Started

/** Started by a command of its own; `recognized`: herdr saw the agent come up, else the pane is the
 * shell the command ran in. */
export type Launched = { name: string; paneId: string; recognized: boolean }

export const launchAgent = async (
  call: Caller,
  mid: string,
  p: { cwd: string; kind: string; command: string; args?: string[] },
): Promise<Launched> => (await call(mid, 'isbell.agent.launch', p, START_TIMEOUT_MS)) as Launched

/** Opens a shell in `cwd` and lets go of it at once: the shell stays in herdr. */
export async function openShell(openThenEnd: Caller, mid: string, cwd: string): Promise<string> {
  const r = (await openThenEnd(
    mid,
    'isbell.terminal',
    { new: { cwd }, mode: 'control', cols: 80, rows: 24 },
    OPEN_TIMEOUT_MS,
  )) as { paneId: string }
  return r.paneId
}
