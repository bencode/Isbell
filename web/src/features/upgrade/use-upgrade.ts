// Upgrading a machine from here: its gateway tries the new isbell out, on Windows restarts with it,
// which ends the call unanswered. The machine coming back is what says how it went.

import { useEffect, useState } from 'react'
import { useSpace } from '../../core/space'
import type { MachineEntry } from '../../model/space'
import { CallError } from '../../model/streams'
import { UPGRADE_METHOD, upgradeOver } from '../../model/upgrade'

/** How long a machine has to come back upgraded, or as it was: a new isbell has 5 minutes to prove
 * itself, after the download. */
const WAIT_MS = 420_000

/** `from`: the version the machine had when it was asked to upgrade. */
export type Upgrade =
  | { phase: 'idle' }
  | { phase: 'upgrading'; from: string; boot: number; since: number }
  | { phase: 'done'; from: string; version: string }
  | { phase: 'failed'; from: string; why: 'failed' | 'notRestarted' | 'timeout'; log?: string }

export function useUpgrade(entry: MachineEntry) {
  const space = useSpace()
  const [upgrade, setUpgrade] = useState<Upgrade>({ phase: 'idle' })
  const mid = entry.state.machine.id
  const { state } = entry
  const { boot } = state
  const { version } = state.machine

  useEffect(() => {
    if (upgrade.phase !== 'upgrading' || !entry.online || !upgradeOver(state, upgrade.boot)) return
    // One that did not hold, the machine tells of itself.
    setUpgrade(
      state.upgrade
        ? { phase: 'idle' }
        : { phase: 'done', from: upgrade.from, version: state.machine.version },
    )
  }, [upgrade, entry.online, state])

  useEffect(() => {
    if (upgrade.phase !== 'upgrading') return
    const timer = setTimeout(
      () =>
        setUpgrade(now => (now === upgrade ? { phase: 'failed', from: upgrade.from, why: 'timeout' } : now)),
      upgrade.since + WAIT_MS - Date.now(),
    )
    return () => clearTimeout(timer)
  }, [upgrade])

  const start = () => {
    if (upgrade.phase === 'upgrading') return
    const at: Upgrade = { phase: 'upgrading', from: version, boot, since: Date.now() }
    setUpgrade(at)
    // What comes after the machine is back, or the wait ran out, changes nothing.
    const settle = (next: Upgrade) => setUpgrade(now => (now === at ? next : now))
    space.call(mid, UPGRADE_METHOD, {}, WAIT_MS).then(
      reply => {
        const log = typeof reply === 'object' && reply !== null && 'log' in reply ? reply.log : undefined
        settle({
          phase: 'failed',
          from: version,
          why: 'notRestarted',
          ...(typeof log === 'string' && log ? { log } : {}),
        })
      },
      (err: unknown) => {
        if (err instanceof CallError && err.code === 'upgrade_failed')
          return settle({ phase: 'failed', from: version, why: 'failed', log: err.message })
        // The restart ends the call: the machine coming back says how it went.
        console.warn('the upgrade call ended unanswered', mid, err)
      },
    )
  }

  /** Back to what the machine shows, once what happened is seen. */
  const clear = () => setUpgrade(now => (now.phase === 'upgrading' ? now : { phase: 'idle' }))

  return { upgrade, start, clear }
}
