// On-demand checks of a machine's agent hooks, herdr integrations, and isbell-tools skill through
// `isbell.file.read`. No background polling: probes run only while a machine's panel is open or a
// chat has no session record yet.

import { useCallback, useEffect, useRef, useState } from 'react'
import { isMissing, read } from '../model/files/remote'
import {
  type AgentSetup,
  agentPaths,
  type ChatAgent,
  evaluateAgentHook,
  evaluateSkill,
  type HookScript,
  hookScriptOf,
  isChatAgent,
  type MachineSetup,
  parseHookScript,
  SKILL_MD_PATH,
  SKILL_VERSION_PATH,
} from '../model/setup-check'
import { type MachineEntry, machineOf, type Space } from '../model/space'
import { isWindows } from '../model/state'
import { useSpace } from './space'

/** Hook scripts and config files are small (a few KiB); cap probes well above any real file. */
const PROBE_MAX = 256 << 10

async function readOptional(open: Space['openStream'], mid: string, path: string): Promise<string | null> {
  try {
    const found = await read(open, mid, path, PROBE_MAX)
    if (!found.bytes) return ''
    return new TextDecoder().decode(found.bytes)
  } catch (err) {
    if (isMissing(err)) return null
    throw err
  }
}

async function probeAgent(
  open: Space['openStream'],
  mid: string,
  agent: ChatAgent,
  script: ReturnType<typeof parseHookScript>,
  hookScript: HookScript,
): Promise<AgentSetup> {
  const paths = agentPaths(agent)
  const configText = await readOptional(open, mid, paths.config)
  const herdrPresent = paths.herdr ? (await readOptional(open, mid, paths.herdr)) !== null : true
  return evaluateAgentHook(agent, script, configText, herdrPresent, hookScript)
}

/** Reads hook and skill status for `entry` while `enabled` (e.g. while its machine panel is open). */
export function useMachineSetup(entry: MachineEntry, enabled: boolean) {
  const space = useSpace()
  const mid = entry.state.machine.id
  const { boot } = entry.state
  const { version } = entry.state.machine
  const agentsKey = entry.state.caps.agentKinds.filter(isChatAgent).join(',')
  const windows = isWindows(entry.state)
  const seqRef = useRef(0)
  const [state, setState] = useState<{
    mid?: string
    boot?: number
    setup?: MachineSetup | undefined
    checking: boolean
    error?: unknown
  }>({ checking: false })

  const probe = useCallback(() => {
    const run = ++seqRef.current
    if (!enabled || !entry.online) {
      setState({ checking: false })
      return
    }
    const agents = agentsKey ? (agentsKey.split(',') as ChatAgent[]) : []
    setState(was => ({
      mid,
      boot,
      setup: was.mid === mid ? was.setup : undefined,
      checking: true,
      error: undefined,
    }))
    void (async () => {
      try {
        const hookScript = hookScriptOf(windows)
        const script = parseHookScript(await readOptional(space.openStream, mid, hookScript.path), hookScript)
        const results: AgentSetup[] = []
        for (const agent of agents) {
          if (seqRef.current !== run) return
          results.push(await probeAgent(space.openStream, mid, agent, script, hookScript))
        }
        if (seqRef.current !== run) return
        const skillVersion = await readOptional(space.openStream, mid, SKILL_VERSION_PATH)
        const hasSkillMd = !skillVersion?.trim()
          ? (await readOptional(space.openStream, mid, SKILL_MD_PATH)) !== null
          : false
        if (seqRef.current !== run) return
        const skill = evaluateSkill(skillVersion, hasSkillMd, version, windows)
        setState({ mid, boot, setup: { script, agents: results, skill }, checking: false })
      } catch (err) {
        if (seqRef.current !== run) return
        console.warn('could not check machine hook/skill setup', mid, err)
        setState(was => ({
          mid,
          boot,
          setup: was.mid === mid ? was.setup : undefined,
          checking: false,
          error: err,
        }))
      }
    })()
  }, [enabled, entry.online, space.openStream, mid, boot, version, agentsKey, windows])

  useEffect(() => {
    probe()
    return () => {
      seqRef.current += 1
    }
  }, [probe])

  return { setup: state.setup, checking: state.checking, error: state.error, refresh: probe }
}

/** Lightweight single-agent probe used only when a chat is sitting in the `noRecord` empty state. */
export function useAgentHookCheck(mid: string, kind: string | undefined, enabled: boolean) {
  const space = useSpace()
  const seqRef = useRef(0)
  const [state, setState] = useState<{
    target?: string
    setup?: AgentSetup | undefined
    checking: boolean
  }>({
    checking: false,
  })

  const probe = useCallback(() => {
    const run = ++seqRef.current
    if (!enabled || !isChatAgent(kind)) {
      setState({ checking: false })
      return
    }
    const target = `${mid}:${kind}`
    setState(was => ({
      target,
      setup: was.target === target ? was.setup : undefined,
      checking: true,
    }))
    void (async () => {
      try {
        const hookScript = hookScriptOf(isWindows(machineOf(space.getSnapshot().machines, mid)?.state))
        const script = parseHookScript(await readOptional(space.openStream, mid, hookScript.path), hookScript)
        if (seqRef.current !== run) return
        const setup = await probeAgent(space.openStream, mid, kind, script, hookScript)
        if (seqRef.current !== run) return
        setState({ target, setup, checking: false })
      } catch (err) {
        if (seqRef.current !== run) return
        console.warn('could not check agent hook setup', mid, kind, err)
        setState({ target, checking: false })
      }
    })()
  }, [enabled, kind, mid, space])

  useEffect(() => {
    probe()
    return () => {
      seqRef.current += 1
    }
  }, [probe])

  return { setup: state.setup, checking: state.checking, refresh: probe }
}
