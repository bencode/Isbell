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

/** The installed hook script a machine runs: agent-hook.sh, or agent-hook.ps1 on Windows, and the
 * commands, for the machine's shell, that install it for an agent. */
export type HookScript = {
  readonly path: string
  readonly version: RegExp
  /** Installs from the installed copy. */
  readonly install: (agent: ChatAgent) => string
  /** Fetches the current copy, then installs from it. */
  readonly fetchInstall: (agent: ChatAgent) => string
  /** Runs one command after another. */
  readonly and: string
}

const SH_HOOK: HookScript = {
  path: '~/.isbell/hooks/agent-hook.sh',
  version: /^ISBELL_HOOK_VERSION=(\d+)\s*$/m,
  install: agent => `sh ~/.isbell/hooks/agent-hook.sh install ${agent}`,
  fetchInstall: agent =>
    `curl -fsSL https://isbell.fmap.cn/agent-hook.sh -o /tmp/agent-hook.sh && sh /tmp/agent-hook.sh install ${agent}`,
  and: ' && ',
}

// Typed in Windows PowerShell, which has no `&&` and runs no script without -ExecutionPolicy.
const PS_HOOK: HookScript = {
  path: '~/.isbell/hooks/agent-hook.ps1',
  version: /^\$ISBELL_HOOK_VERSION = (\d+)\s*$/m,
  install: agent =>
    `powershell -ExecutionPolicy Bypass -File $HOME\\.isbell\\hooks\\agent-hook.ps1 install ${agent}`,
  fetchInstall: agent =>
    `irm https://isbell.fmap.cn/agent-hook.ps1 -OutFile $env:TEMP\\agent-hook.ps1; powershell -ExecutionPolicy Bypass -File $env:TEMP\\agent-hook.ps1 install ${agent}`,
  and: '; ',
}

export const hookScriptOf = (windows: boolean): HookScript => (windows ? PS_HOOK : SH_HOOK)

export const SKILL_VERSION_PATH = '~/.isbell/skills/isbell-tools/VERSION'
export const SKILL_MD_PATH = '~/.isbell/skills/isbell-tools/SKILL.md'

export const SKILL_UPDATE_COMMAND = 'sh ~/.isbell/skills/isbell-tools/update.sh'

/** One-line install for isbell-tools matching the machine's installed isbell version (docs/setup.md). */
export const SKILL_INSTALL_COMMAND =
  'v=$(isbell --version | awk \'{print $2}\') && d=$(mktemp -d) && curl -fsSL "https://isbell.fmap.cn/releases/v$v/isbell-tools.tar.gz" -o "$d/isbell-tools.tar.gz" && mkdir -p ~/.isbell/skills ~/.agents/skills && tar -xzf "$d/isbell-tools.tar.gz" -C ~/.isbell/skills && ln -sfn ~/.isbell/skills/isbell-tools ~/.agents/skills/isbell-tools && rm -rf "$d"'

// Typed in Windows PowerShell 5.1: no `&&`, `sh`, `awk`, `mktemp`, or `ln`; uses built-in tar.exe
// and an NTFS junction (which needs no admin rights or Developer Mode).
export const SKILL_UPDATE_COMMAND_WINDOWS =
  '& { $ErrorActionPreference = \'Stop\'; $v = ((isbell --version) -split \'\\s+\')[1]; if ($LASTEXITCODE -or -not $v) { throw \'isbell --version failed\' }; $d = Join-Path $env:TEMP ("isbell-tools-" + [guid]::NewGuid().ToString(\'N\')); New-Item -ItemType Directory -Path $d | Out-Null; try { iwr -UseBasicParsing "https://isbell.fmap.cn/releases/v$v/isbell-tools.tar.gz" -OutFile "$d\\isbell-tools.tar.gz"; & "$env:WINDIR\\System32\\tar.exe" -xzf "$d\\isbell-tools.tar.gz" -C "$HOME\\.isbell\\skills"; if ($LASTEXITCODE) { throw \'tar failed\' } } finally { Remove-Item -LiteralPath $d -Recurse -Force -ErrorAction SilentlyContinue } }'

export const SKILL_INSTALL_COMMAND_WINDOWS =
  '& { $ErrorActionPreference = \'Stop\'; $v = ((isbell --version) -split \'\\s+\')[1]; if ($LASTEXITCODE -or -not $v) { throw \'isbell --version failed\' }; $d = Join-Path $env:TEMP ("isbell-tools-" + [guid]::NewGuid().ToString(\'N\')); New-Item -ItemType Directory -Path $d | Out-Null; try { iwr -UseBasicParsing "https://isbell.fmap.cn/releases/v$v/isbell-tools.tar.gz" -OutFile "$d\\isbell-tools.tar.gz"; New-Item -ItemType Directory -Force "$HOME\\.isbell\\skills", "$HOME\\.agents\\skills" | Out-Null; & "$env:WINDIR\\System32\\tar.exe" -xzf "$d\\isbell-tools.tar.gz" -C "$HOME\\.isbell\\skills"; if ($LASTEXITCODE) { throw \'tar failed\' }; $l = "$HOME\\.agents\\skills\\isbell-tools"; $cur = Get-Item -LiteralPath $l -Force -ErrorAction SilentlyContinue; if ($cur) { if ($cur.Attributes -band [IO.FileAttributes]::ReparsePoint) { [IO.Directory]::Delete($l) } else { throw "$l already exists" } }; New-Item -ItemType Junction -Path $l -Target "$HOME\\.isbell\\skills\\isbell-tools" | Out-Null } finally { Remove-Item -LiteralPath $d -Recurse -Force -ErrorAction SilentlyContinue } }'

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

/** Reads the installed hook script's version; null means file absent. */
export function parseHookScript(
  text: string | null,
  hookScript: HookScript,
  spec: HookSpec = HOOK_SPEC,
): HookScriptState {
  if (text === null) return { state: 'missing' }
  const match = hookScript.version.exec(text)
  if (!match) return { state: 'unreadable' }
  const version = Number(match[1])
  if (!Number.isInteger(version)) return { state: 'unreadable' }
  return version < spec.version
    ? { state: 'outdated', version, latest: spec.version }
    : { state: 'current', version }
}

/** Whether a registration runs the hook script whose path, from home, is `marker`. */
function hasCommand(entry: unknown, marker: string): boolean {
  if (!isRecord(entry)) return false
  if (typeof entry.command === 'string' && entry.command.includes(marker)) return true
  if (Array.isArray(entry.hooks)) {
    return entry.hooks.some(h => isRecord(h) && typeof h.command === 'string' && h.command.includes(marker))
  }
  return false
}

function checkEventMap(
  map: unknown,
  required: readonly string[],
  marker: string,
): { registered: boolean; missingEvents: string[] } {
  const ours = (entry: unknown) => hasCommand(entry, marker)
  if (!isRecord(map)) return { registered: false, missingEvents: [...required] }
  let registered = false
  const missingEvents: string[] = []
  for (const event of required) {
    const handlers = map[event]
    const ok = Array.isArray(handlers) && handlers.some(ours)
    if (ok) registered = true
    else missingEvents.push(event)
  }
  if (!registered) {
    // Also detect registration under any other event name so we report outdated rather than missing.
    for (const handlers of Object.values(map)) {
      if (Array.isArray(handlers) && handlers.some(ours)) {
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
  hookScript: HookScript,
): string | undefined {
  const parts: string[] = []
  if (needsHook)
    parts.push(script.state === 'current' ? hookScript.install(agent) : hookScript.fetchInstall(agent))
  const target = AGENT_PATHS[agent].herdrTarget
  if (herdrMissing && target) parts.push(`herdr integration install ${target}`)
  return parts.length ? parts.join(hookScript.and) : undefined
}

/** Evaluates one agent's hook and herdr integration state from its probed files. */
export function evaluateAgentHook(
  agent: ChatAgent,
  script: HookScriptState,
  configText: string | null,
  herdrPresent: boolean,
  hookScript: HookScript,
  spec: HookSpec = HOOK_SPEC,
): AgentSetup {
  // What its registrations hold: its path, from home.
  const marker = hookScript.path.slice(1)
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
          ? checkEventMap(parsed.isbell, spec.agyEvents, marker)
          : checkEventMap(parsed.hooks, spec.events, marker)
      if (!registered) hook = { state: 'missing' }
      else if (script.state !== 'current' || missingEvents.length > 0)
        hook = { state: 'outdated', scriptOutdated, missingEvents }
      else hook = { state: 'current' }
    }
  }

  const needsHook = hook.state === 'missing' || hook.state === 'outdated'
  const command = hookCommand(agent, script, needsHook, herdrMissing, hookScript)
  return command ? { agent, hook, herdrMissing, command } : { agent, hook, herdrMissing }
}

/** Whether an agent's hook, or herdr's own part of it, was set up and no longer works as it should. One
 * never set up may be left so on purpose. */
export const hookNeedsWork = ({ hook, herdrMissing }: AgentSetup): boolean =>
  hook.state === 'outdated' || hook.state === 'unreadable' || (hook.state === 'current' && herdrMissing)

/** Evaluates `~/.isbell/skills/isbell-tools` against the machine's installed `isbell` version. */
export function evaluateSkill(
  versionText: string | null,
  hasSkillMd: boolean,
  machineVersion: string,
  windows = false,
): SkillState {
  const have = versionText?.trim() ?? ''
  if (have) {
    return behind(have, machineVersion)
      ? {
          state: 'outdated',
          version: have,
          latest: machineVersion,
          command: windows ? SKILL_UPDATE_COMMAND_WINDOWS : SKILL_UPDATE_COMMAND,
        }
      : { state: 'current', version: have }
  }
  if (hasSkillMd) return { state: 'checkout' }
  return { state: 'missing', command: windows ? SKILL_INSTALL_COMMAND_WINDOWS : SKILL_INSTALL_COMMAND }
}
