import { useCallback, useEffect, useRef, useState } from 'react'
import { useSpace } from '../../core/space'
import { type Footer, type Mode, readFooter, readsFooter, stepToMode } from '../../model/agent-footer'
import { agentScreenVisible, sendKeys } from '../../model/herdr'
import { type AgentStatus, settled } from '../../model/state'

const EVERY_MS = 10_000
const STEP_MS = 250

/** What was learnt of an agent, with the agent it was learnt of: another agent in the pane does
 * not inherit it. `failed`: the mode last asked for and not reached, until a reading shows it.
 * `misses`: readings in a row that found nothing. */
type Known = { paneId: string; kind: string | undefined; footer?: Footer; failed?: Mode; misses: number }

// Readings that find nothing before an agent's footer counts as one this reader no longer knows,
// as when the agent has changed how it draws it.
const UNREAD_AFTER = 2

/**
 * What the agent shows under its input box, read off its screen when the chat shows it, when the
 * agent's status changes, and every 10 seconds while the page is in view; the last reading is kept
 * while a question or a menu hides it. `switchTo` steps it to another mode with its own ⇧Tab.
 */
export function useAgentFooter(mid: string, paneId: string, kind: string | undefined, status: AgentStatus) {
  const { call } = useSpace()
  const [known, setKnown] = useState<Known>()
  const [switching, setSwitching] = useState<Mode>()
  // Keys go on being pressed only while the chat is shown.
  const live = useRef(true)
  // A reading taken while a switch goes on may be from before its last step.
  const stepping = useRef(false)

  const learn = useCallback(
    (next: { footer?: Footer; failed?: Mode | undefined; missed?: true }) =>
      setKnown(was => {
        const same = was?.paneId === paneId && was.kind === kind
        const footer = next.footer ?? (same ? was.footer : undefined)
        const failed = 'failed' in next ? next.failed : same ? was.failed : undefined
        const misses = next.footer ? 0 : (same ? was.misses : 0) + (next.missed ? 1 : 0)
        return {
          paneId,
          kind,
          misses,
          ...(footer ? { footer } : {}),
          ...(failed && footer?.mode !== failed ? { failed } : {}),
        }
      }),
    [paneId, kind],
  )

  // Read again as the status changes, besides every while.
  useEffect(() => {
    if (!readsFooter(kind)) return
    let gone = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const tick = async () => {
      clearTimeout(timer)
      if (document.visibilityState !== 'visible') return
      try {
        const footer = readFooter(kind, await agentScreenVisible(call, mid, paneId))
        // Only at its input box does a footer that cannot be read say something: while it works or
        // asks, the footer may be away for a while.
        if (!gone && !stepping.current && (footer || settled(status)))
          learn(footer ? { footer } : { missed: true })
      } catch (err) {
        console.warn('could not read the footer of', paneId, err)
      }
      if (!gone) timer = setTimeout(tick, EVERY_MS)
    }
    const wake = () => void tick()
    void tick()
    document.addEventListener('visibilitychange', wake)
    return () => {
      gone = true
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', wake)
    }
  }, [call, mid, paneId, kind, learn, status])

  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
    }
  }, [])

  const switchTo = useCallback(
    (mode: Mode) => {
      if (!kind) return
      setSwitching(mode)
      learn({ failed: undefined })
      stepping.current = true
      stepToMode(
        {
          read: () => agentScreenVisible(call, mid, paneId),
          press: () => sendKeys(call, mid, paneId, ['shift+tab']),
          pause: () => new Promise(done => setTimeout(done, STEP_MS)),
          live: () => live.current,
        },
        kind,
        mode,
      )
        .then(
          // Left part way when the chat was hidden, as when stuck.
          ({ end, footer }) =>
            learn({ ...(footer ? { footer } : {}), ...(end === 'done' ? {} : { failed: mode }) }),
          (err: unknown) => {
            console.error('could not switch', paneId, 'to', mode, err)
            learn({ failed: mode })
          },
        )
        .finally(() => {
          stepping.current = false
          setSwitching(undefined)
        })
    },
    [call, mid, paneId, kind, learn],
  )

  const mine = known?.paneId === paneId && known.kind === kind ? known : undefined
  // Never read, as opposed to hidden for now behind a question or a menu.
  const unread = !mine?.footer && (mine?.misses ?? 0) >= UNREAD_AFTER
  return { footer: mine?.footer, unread, switching, failed: mine?.failed, switchTo }
}
