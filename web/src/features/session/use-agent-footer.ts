import { useCallback, useEffect, useRef, useState } from 'react'
import { useSpace } from '../../core/space'
import { type Footer, readFooter, readsFooter, stepOnce } from '../../model/agent-footer'
import { agentScreenVisible, sendKeys } from '../../model/herdr'
import { type AgentStatus, settled } from '../../model/state'
import { parseTerminalPrompt } from '../../model/terminal-prompt'

const EVERY_MS = 10_000
// While a menu is up, to see it gone soon after it is answered.
const MENU_EVERY_MS = 2_000
const STEP_MS = 250

/** What was learnt of an agent, with the agent it was learnt of: another agent in the pane does
 * not inherit it. `stuck`: the last ⇧Tab was not seen taken. `menu`: the agent has stopped with a
 * menu up in place of its footer, as Codex asks whether to carry out a plan, without herdr seeing it
 * ask. `misses`: readings in a row that found neither. */
type Known = {
  paneId: string
  kind: string | undefined
  footer?: Footer
  stuck?: true
  menu?: true
  misses: number
}

// Readings that find nothing before an agent's footer counts as one this reader no longer knows,
// as when the agent has changed how it draws it.
const UNREAD_AFTER = 2

/**
 * What the agent shows under its input box, read off its screen when the chat shows it, when the
 * agent's status changes, and every 10 seconds while the page is in view; the last reading is kept
 * while a question or a menu hides it. `menu`: a menu is up while it has stopped. `step` presses its
 * own ⇧Tab once.
 */
export function useAgentFooter(mid: string, paneId: string, kind: string | undefined, status: AgentStatus) {
  const { call } = useSpace()
  const [known, setKnown] = useState<Known>()
  const [stepping, setStepping] = useState(false)
  // A ⇧Tab is pressed only while the chat is shown.
  const live = useRef(true)
  // A reading taken while a step goes on, or begun before one, may be from before it.
  const pressing = useRef(false)
  const steps = useRef(0)

  const learn = useCallback(
    (next: { footer?: Footer; stuck?: boolean; missed?: true; menu?: true }) =>
      setKnown(was => {
        const same = was?.paneId === paneId && was.kind === kind
        const footer = next.footer ?? (same ? was.footer : undefined)
        // Until the next ⇧Tab, or until the footer shows a step taken another way.
        const moved =
          next.footer &&
          (next.footer.mode !== was?.footer?.mode || next.footer.effort !== was?.footer?.effort)
        const stuck = next.stuck ?? (same && !moved ? was.stuck : undefined)
        const misses = next.footer || next.menu ? 0 : (same ? was.misses : 0) + (next.missed ? 1 : 0)
        // Until a reading finds something else.
        const menu = next.menu ?? (next.footer || next.missed ? undefined : same ? was.menu : undefined)
        return {
          paneId,
          kind,
          misses,
          ...(footer ? { footer } : {}),
          ...(stuck ? { stuck: true as const } : {}),
          ...(menu ? { menu } : {}),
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
      let menu = false
      try {
        const at = steps.current
        const screen = await agentScreenVisible(call, mid, paneId)
        const footer = readFooter(kind, screen)
        // Only once it has stopped does no footer say something: while it works or asks, the footer
        // may be away for a while.
        const prompt = footer || !settled(status) ? undefined : parseTerminalPrompt(screen)
        menu = prompt?.kind === 'menu' || prompt?.kind === 'multiselect'
        if (!gone && !pressing.current && steps.current === at && (footer || settled(status)))
          learn(footer ? { footer } : menu ? { menu: true } : { missed: true })
      } catch (err) {
        console.warn('could not read the footer of', paneId, err)
      }
      if (!gone) timer = setTimeout(tick, menu ? MENU_EVERY_MS : EVERY_MS)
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

  // Not while it works or asks: a ⇧Tab could answer a question.
  const busy = status === 'working' || status === 'blocked'
  const step = useCallback(() => {
    if (!kind || busy || pressing.current) return
    pressing.current = true
    steps.current += 1
    setStepping(true)
    learn({ stuck: false })
    stepOnce(
      {
        read: () => agentScreenVisible(call, mid, paneId),
        press: () => sendKeys(call, mid, paneId, ['shift+tab']),
        pause: () => new Promise(done => setTimeout(done, STEP_MS)),
        live: () => live.current,
      },
      kind,
    )
      .then(
        // Left part way when the chat was hidden, as when stuck.
        ({ end, footer }) => learn({ ...(footer ? { footer } : {}), stuck: end !== 'done' }),
        (err: unknown) => {
          console.error('could not press ⇧Tab in', paneId, err)
          learn({ stuck: true })
        },
      )
      .finally(() => {
        pressing.current = false
        setStepping(false)
      })
  }, [call, mid, paneId, kind, busy, learn])

  const mine = known?.paneId === paneId && known.kind === kind ? known : undefined
  // Never read, as opposed to hidden for now behind a question or a menu.
  const unread = !mine?.footer && (mine?.misses ?? 0) >= UNREAD_AFTER
  // Only while it has stopped: once it works again, the menu was answered.
  const menu = !!mine?.menu && settled(status)
  return { footer: mine?.footer, unread, menu, stepping, stuck: !!mine?.stuck, step }
}
