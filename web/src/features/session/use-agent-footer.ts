import { useCallback, useEffect, useRef, useState } from 'react'
import { useSpace } from '../../core/space'
import {
  type Footer,
  readFooter,
  readsFooter,
  reportsFooter,
  stepOnce,
  withReported,
} from '../../model/agent-footer'
import { type CodexAsked, codexAsked } from '../../model/codex-asked'
import { agentNote, agentScreenVisible, type Caller, sendKeys } from '../../model/herdr'
import { type ModelMenu, readModelMenu, switched } from '../../model/model-menu'
import { type AgentStatus, settled } from '../../model/state'
import { parseTerminalPrompt } from '../../model/terminal-prompt'

const EVERY_MS = 10_000
// While a menu is up, to see it gone soon after it is answered.
const MENU_EVERY_MS = 2_000
const STEP_MS = 250

/** What the agent's hook last reported of its footer: null where it reported none, undefined where
 * herdr could not be asked. */
const reportedOf = (call: Caller, mid: string, paneId: string) =>
  agentNote(call, mid, paneId).then(
    note => note.reported ?? null,
    (err: unknown) => {
      console.warn('could not read what the hook in', paneId, 'reported', err)
      return undefined
    },
  )

/** What was learnt of an agent, with the agent it was learnt of: another agent in the pane does not
 * inherit it. `reported`: what its hook last reported of its footer. `stuck`: the last ⇧Tab was not
 * seen taken. `menu`: the agent has stopped with a menu up in place of its footer, as Codex asks
 * whether to carry out a plan, without herdr seeing it ask. `models`: that menu is its /model's, which
 * is no question. `codex`: what Codex waits on. `misses`: readings in a row that found
 * neither. */
type Known = {
  paneId: string
  kind: string | undefined
  footer?: Footer
  reported?: Footer
  stuck?: true
  menu?: true
  models?: ModelMenu
  codex?: CodexAsked | undefined
  misses: number
}

// Readings that find nothing before an agent's footer counts as one this reader no longer knows,
// as when the agent has changed how it draws it.
const UNREAD_AFTER = 2

/**
 * What the agent shows under its input box, read off its screen when the chat shows it, when the
 * agent's status changes, and every 10 seconds while the page is in view, with what its hook
 * reports of it; the last reading is kept while a question or a menu hides it. `menu`: a menu is up
 * while it has stopped, `models` where it is its /model's. `step` presses its own ⇧Tab once; `reread`
 * reads again now.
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
    (next: {
      footer?: Footer
      reported?: Footer | null | undefined
      stuck?: boolean
      missed?: true
      menu?: true
      /** Given by every reading of the screen, undefined where it shows none. */
      models?: ModelMenu | undefined
      codex?: CodexAsked | undefined
    }) =>
      setKnown(was => {
        const same = was?.paneId === paneId && was.kind === kind
        const footer = next.footer ?? (same ? was.footer : undefined)
        const reported = next.reported === undefined ? (same ? was.reported : undefined) : next.reported
        // Until the next ⇧Tab, or until the footer shows a step taken another way.
        const moved =
          next.footer &&
          (next.footer.mode !== was?.footer?.mode || next.footer.effort !== was?.footer?.effort)
        const stuck = next.stuck ?? (same && !moved ? was.stuck : undefined)
        const misses =
          next.footer || next.menu || next.models ? 0 : (same ? was.misses : 0) + (next.missed ? 1 : 0)
        // Until a reading finds something else.
        const found = next.footer || next.missed || next.menu || next.models
        const menu = found ? next.menu : same ? was.menu : undefined
        const models = 'models' in next ? next.models : same ? was.models : undefined
        return {
          paneId,
          kind,
          misses,
          codex: 'codex' in next ? next.codex : same ? was.codex : undefined,
          ...(footer ? { footer } : {}),
          ...(reported ? { reported } : {}),
          ...(stuck ? { stuck: true as const } : {}),
          ...(menu ? { menu } : {}),
          ...(models ? { models } : {}),
        }
      }),
    [paneId, kind],
  )

  const [reads, setReads] = useState(0)
  const reread = useCallback(() => setReads(n => n + 1), [])

  // Read again as the status changes, or when asked to, besides every while.
  useEffect(() => {
    void reads
    if (!readsFooter(kind)) return
    let gone = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const tick = async () => {
      clearTimeout(timer)
      if (document.visibilityState !== 'visible') return
      let up = false
      let codex: CodexAsked | undefined
      try {
        const at = steps.current
        const [screen, reported] = await Promise.all([
          agentScreenVisible(call, mid, paneId),
          reportsFooter(kind) ? reportedOf(call, mid, paneId) : undefined,
        ])
        const bottom = readFooter(kind, screen)
        const footer = bottom && { ...bottom, ...switched(kind, screen) }
        // herdr takes Claude Code's asking whether to switch, a step of it, for a question.
        const models = status !== 'working' ? readModelMenu(kind, screen) : undefined
        // Only once it has stopped does no footer say something: while it works or asks, the footer
        // may be away for a while.
        const prompt = footer || models || !settled(status) ? undefined : parseTerminalPrompt(screen)
        const menu = prompt?.kind === 'menu' || prompt?.kind === 'multiselect'
        up = menu || !!models
        codex = codexAsked(kind, status, screen)
        if (!gone && !pressing.current && steps.current === at) {
          const seen = {
            ...(footer ? { footer } : {}),
            ...(menu ? { menu: true as const } : {}),
            ...(footer || menu || models ? {} : { missed: true as const }),
          }
          learn({ ...(footer || models || settled(status) ? seen : {}), models, reported, codex })
        }
      } catch (err) {
        console.warn('could not read the footer of', paneId, err)
        const unread = codexAsked(kind, status, '')
        if (unread && !gone) learn({ codex: unread })
      }
      if (!gone) timer = setTimeout(tick, codex?.rereadMs ?? (up ? MENU_EVERY_MS : EVERY_MS))
    }
    const wake = () => void tick()
    void tick()
    document.addEventListener('visibilitychange', wake)
    return () => {
      gone = true
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', wake)
    }
  }, [call, mid, paneId, kind, learn, status, reads])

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
        ...(reportsFooter(kind)
          ? { reported: async () => (await reportedOf(call, mid, paneId)) ?? undefined }
          : {}),
        press: () => sendKeys(call, mid, paneId, ['shift+tab']),
        pause: () => new Promise(done => setTimeout(done, STEP_MS)),
        live: () => live.current,
      },
      kind,
    )
      .then(
        // Left part way when the chat was hidden, as when stuck.
        ({ end, footer, reported }) =>
          learn({ ...(footer ? { footer } : {}), reported, stuck: end !== 'done' }),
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
  const footer = withReported(kind, mine?.footer, mine?.reported)
  // Never read, as opposed to hidden for now behind a question or a menu.
  const unread = !footer && (mine?.misses ?? 0) >= UNREAD_AFTER
  // Only while it has stopped: once it works again, the menu was answered.
  const menu = !!mine?.menu && settled(status)
  // Another object with each reading, by which it is told from what was read before.
  const models = status !== 'working' ? mine?.models : undefined
  return { footer, unread, menu, codex: mine?.codex, models, stepping, stuck: !!mine?.stuck, step, reread }
}
