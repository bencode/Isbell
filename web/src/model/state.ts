// What a gateway publishes about its machine, as crates/isbell-proto/src/state.rs defines it.

export type MachineInfo = { id: string; name: string; hostname: string; os: string; version: string }

export type HerdrState = {
  status: 'ready' | 'unavailable' | 'incompatible'
  version?: string
  protocol?: number
}

export type Caps = { methods: string[]; agentKinds: string[] }

export type AgentStatus = 'idle' | 'working' | 'blocked' | 'done' | 'unknown'

/** The agent is not running: idle, or done with its turn. herdr has its scrollback only then. */
export const settled = (status: AgentStatus) => status === 'idle' || status === 'done'

export type Agent = {
  paneId: string
  /** Its herdr name: a handle the CLI drives it by, not what it is called (`role`). */
  name?: string
  /** Its name: the role its session took (`isbell role name`), as it left it on its pane. */
  role?: string
  kind?: string
  status: AgentStatus
  /** Milliseconds on the gateway's clock. */
  statusSince: number
  cwd?: string
  title?: string
  /** What it is on now, in a line, as it or its lead put it (`isbell agent label`). */
  label?: string
}

/** A file being shared by link; its key is not in state, which the relay keeps. */
export type Share = {
  id: string
  /** The file, absolute. */
  path: string
  /** Milliseconds on the gateway's clock. */
  expiresAt: number
}

export type MachineState = {
  machine: MachineInfo
  /** The gateway process: a higher boot means it restarted. */
  boot: number
  rev: number
  herdr: HerdrState
  caps: Caps
  agents: Agent[]
  /** Absent from gateways that share nothing, or cannot. */
  shares?: Share[]
  /** The upgrade under way, or how the last one went; absent where there was none, and from gateways
   * that do not tell: before 0.23, and on Windows. */
  upgrade?: MachineUpgrade
}

/** A gateway replacing its isbell. `trial`: `to` is in place and has yet to prove itself; `back`: it
 * did not, and `from` runs again; `notSwapped`: cut short before `to` was in place. */
export type MachineUpgrade = {
  from: string
  to: string
  phase: 'trial' | 'done' | 'back' | 'notSwapped'
  /** Why `to` was given up: it kept quitting, or did not stay connected. */
  why?: 'crashed' | 'offline'
}

export const isNewer = (a: MachineState, b: MachineState): boolean =>
  a.boot > b.boot || (a.boot === b.boot && a.rev > b.rev)

/** A state from the relay, if it has the shape this client reads. */
/** Whether the machine is a Windows one, whose paths the web reads in its own form (files/paths.ts). */
export const isWindows = (state: MachineState | undefined) => state?.machine.os === 'windows'

/** Whether a pane's title can be given from here: herdr's `pane.rename`, let through since 0.17. */
export const canRetitle = (state: MachineState | undefined) => !!state?.caps.methods.includes('pane.rename')

/** Whether the gateway puts on each agent the role its pane shows (`Agent.role`). It came in the
 * release that let `pane.rename` through, which is how an older gateway is told. */
export const knowsRoles = (state: MachineState) => canRetitle(state)

export function readState(value: unknown): MachineState | undefined {
  const s = value as Partial<MachineState> | null
  const ok =
    typeof s?.machine?.id === 'string' &&
    typeof s.boot === 'number' &&
    typeof s.rev === 'number' &&
    Array.isArray(s.agents) &&
    Array.isArray(s.caps?.agentKinds)
  if (!ok) console.warn('ignoring unreadable machine state', value)
  return ok ? (s as MachineState) : undefined
}
