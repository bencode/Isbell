// Pure checks of whether a machine has Isbell's agent hooks, herdr integrations, and isbell-tools
// skill installed and current, plus the exact shell commands to install or update them.

import { CHAT_AGENTS } from './agents'
import { behind } from './upgrade'

export type HookSpec = {
  readonly version: number
  readonly events: readonly string[]
  readonly agyEvents: readonly string[]
}

export type ChatAgent = 'claude' | 'codex' | 'pi' | 'agy'

export type HookScriptState =
  | { state: 'current'; version: number }
  | { state: 'outdated'; version: number; latest: number }
  | { state: 'missing' }
  | { state: 'unreadable' }

export type AgentHookState =
  | { state: 'current' }
  | { state: 'outdated'; scriptOutdated: boolean; missingEvents: string[] }
  | { state: 'missing' }
  | { state: 'unreadable' }

export type AgentSetup = {
  agent: ChatAgent
  hook: AgentHookState
  /** True when herdr's own status/session integration file is missing (pi, agy). */
  herdrMissing: boolean
  /** Copyable shell command to fix missing/outdated hook and/or herdr integration; undefined when ready. */
  command?: string
}

export type SkillState =
  | { state: 'current'; version: string }
  | { state: 'outdated'; version: string; latest: string; command: string }
  | { state: 'checkout' }
  | { state: 'missing'; command: string }

export type MachineSetup = {
  script: HookScriptState
  agents: AgentSetup[]
  skill: SkillState
}

/** The hook specification built into this web app from integrations/agent-hook.sh. */
export const HOOK_SPEC: HookSpec = __ISBELL_HOOK__

export const HOOK_SCRIPT_PATH = '~/.isbell/hooks/agent-hook.sh'
export const SKILL_VERSION_PATH = '~/.isbell/skills/isbell-tools/VERSION'
export const SKILL_MD_PATH = '~/.isbell/skills/isbell-tools/SKILL.md'

const HOOK_MARKER = '/.isbell/hooks/agent-hook.sh'
const FETCH_HOOK = 'curl -fsSL https://isbell.fmap.dev/agent-hook.sh -o /tmp/agent-hook.sh'
export const SKILL_UPDATE_COMMAND = 'sh ~/.isbell/skills/isbell-tools/update.sh'

/** One-line install for isbell-tools matching the machine's installed isbell version (docs/setup.md). */
export const SKILL_INSTALL_COMMAND =
  'v=$(isbell --version | awk \'{print $2}\') && d=$(mktemp -d) && curl -fsSL "https://isbell.fmap.dev/releases/v$v/isbell-tools.tar.gz" -o "$d/isbell-tools.tar.gz" && mkdir -p ~/.isbell/skills ~/.agents/skills && tar -xzf "$d/isbell-tools.tar.gz" -C ~/.isbell/skills && ln -sfn ~/.isbell/skills/isbell-tools ~/.agents/skills/isbell-tools && rm -rf "$d"'

const AGENT_PATHS: Readonly<Record<ChatAgent, { config: string; herdr?: string; herdrTarget?: string }>> = {
  claude: { config: '~/.claude/settings.json' },
  codex: { config: '~/.codex/hooks.json' },
  pi: {
    config: '~/.pi/agent/extensions/isbell-agent-hook.ts',
    herdr: '~/.pi/agent/extensions/herdr-agent-state.ts',
    herdrTarget: 'pi',
  },
  agy: {
    config: '~/.gemini/config/hooks.json',
    herdr: '~/.gemini/config/hooks/herdr-agent-state.sh',
    herdrTarget: 'antigravity-cli',
  },
}

export const AGENT_LABEL: Readonly<Record<ChatAgent, string>> = {
  claude: 'Claude',
  codex: 'Codex',
  pi: 'pi',
  agy: 'agy',
}

const CHAT_SET = new Set<string>(CHAT_AGENTS)

export const isChatAgent = (kind: string | undefined): kind is ChatAgent =>
  kind !== undefined && CHAT_SET.has(kind) && kind in AGENT_PATHS

export const agentPaths = (agent: ChatAgent): { config: string; herdr?: string } => {
  const { config, herdr } = AGENT_PATHS[agent]
  return herdr ? { config, herdr } : { config }
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

/** Reads `ISBELL_HOOK_VERSION=<n>` from `~/.isbell/hooks/agent-hook.sh`; null means file absent. */
export function parseHookScript(text: string | null, spec: HookSpec = HOOK_SPEC): HookScriptState {
  if (text === null) return { state: 'missing' }
  const match = /^ISBELL_HOOK_VERSION=(\d+)\s*$/m.exec(text)
  if (!match) return { state: 'unreadable' }
  const version = Number(match[1])
  if (!Number.isInteger(version)) return { state: 'unreadable' }
  return version < spec.version
    ? { state: 'outdated', version, latest: spec.version }
    : { state: 'current', version }
}

function hasCommand(entry: unknown): boolean {
  if (!isRecord(entry)) return false
  if (typeof entry.command === 'string' && entry.command.includes(HOOK_MARKER)) return true
  if (Array.isArray(entry.hooks)) {
    return entry.hooks.some(
      h => isRecord(h) && typeof h.command === 'string' && h.command.includes(HOOK_MARKER),
    )
  }
  return false
}

function checkEventMap(
  map: unknown,
  required: readonly string[],
): { registered: boolean; missingEvents: string[] } {
  if (!isRecord(map)) return { registered: false, missingEvents: [...required] }
  let registered = false
  const missingEvents: string[] = []
  for (const event of required) {
    const handlers = map[event]
    const ok = Array.isArray(handlers) && handlers.some(hasCommand)
    if (ok) registered = true
    else missingEvents.push(event)
  }
  if (!registered) {
    // Also detect registration under any other event name so we report outdated rather than missing.
    for (const handlers of Object.values(map)) {
      if (Array.isArray(handlers) && handlers.some(hasCommand)) {
        registered = true
        break
      }
    }
  }
  return { registered, missingEvents }
}

function hookCommand(
  agent: ChatAgent,
  script: HookScriptState,
  needsHook: boolean,
  herdrMissing: boolean,
): string | undefined {
  const parts: string[] = []
  if (needsHook) {
    if (script.state === 'current') parts.push(`sh ${HOOK_SCRIPT_PATH} install ${agent}`)
    else parts.push(`${FETCH_HOOK} && sh /tmp/agent-hook.sh install ${agent}`)
  }
  const target = AGENT_PATHS[agent].herdrTarget
  if (herdrMissing && target) parts.push(`herdr integration install ${target}`)
  return parts.length ? parts.join(' && ') : undefined
}

/** Evaluates one agent's hook and herdr integration state from its probed files. */
export function evaluateAgentHook(
  agent: ChatAgent,
  script: HookScriptState,
  configText: string | null,
  herdrPresent: boolean,
  spec: HookSpec = HOOK_SPEC,
): AgentSetup {
  const needsHerdr = AGENT_PATHS[agent].herdr !== undefined
  const herdrMissing = needsHerdr && !herdrPresent
  const scriptOutdated = script.state !== 'current'

  let hook: AgentHookState
  if (agent === 'pi') {
    if (configText === null) hook = { state: 'missing' }
    else if (script.state !== 'current') hook = { state: 'outdated', scriptOutdated: true, missingEvents: [] }
    else hook = { state: 'current' }
  } else if (configText === null) {
    hook = { state: 'missing' }
  } else {
    let parsed: unknown
    try {
      parsed = JSON.parse(configText)
    } catch {
      parsed = undefined
    }
    if (!isRecord(parsed)) {
      hook = { state: 'unreadable' }
    } else {
      const { registered, missingEvents } =
        agent === 'agy'
          ? checkEventMap(parsed.isbell, spec.agyEvents)
          : checkEventMap(parsed.hooks, spec.events)
      if (!registered) hook = { state: 'missing' }
      else if (script.state !== 'current' || missingEvents.length > 0)
        hook = { state: 'outdated', scriptOutdated, missingEvents }
      else hook = { state: 'current' }
    }
  }

  const needsHook = hook.state === 'missing' || hook.state === 'outdated'
  const command = hookCommand(agent, script, needsHook, herdrMissing)
  return command ? { agent, hook, herdrMissing, command } : { agent, hook, herdrMissing }
}

/** Evaluates `~/.isbell/skills/isbell-tools` against the machine's installed `isbell` version. */
export function evaluateSkill(
  versionText: string | null,
  hasSkillMd: boolean,
  machineVersion: string,
): SkillState {
  const have = versionText?.trim() ?? ''
  if (have) {
    return behind(have, machineVersion)
      ? { state: 'outdated', version: have, latest: machineVersion, command: SKILL_UPDATE_COMMAND }
      : { state: 'current', version: have }
  }
  if (hasSkillMd) return { state: 'checkout' }
  return { state: 'missing', command: SKILL_INSTALL_COMMAND }
}
