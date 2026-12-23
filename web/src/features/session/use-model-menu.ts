import { useCallback, useEffect, useRef, useState } from 'react'
import { errorText, useI18n } from '../../core/i18n'
import { useSpace } from '../../core/space'
import { agentScreenVisible, prompt, sendKeys } from '../../model/herdr'
import type { MenuIo } from '../../model/menu-keys'
import { type ModelMenu, type Row, switchesModel } from '../../model/model-menu'
import {
  adjust,
  commit,
  type End,
  leave,
  more,
  openMenu,
  pickRow,
  search,
} from '../../model/model-menu/drive'
import { type AgentStatus, settled } from '../../model/state'

type Shown = { menu?: ModelMenu; problem?: 'lost' | { text: string } }

/** The agent's /model menu, worked from the chat. `up`: as last seen on the agent's
 * screen, another object with each reading; one left there is shown here too. `onDone`: once it is gone, for what it set to be read.
 * One opened here is backed out of as the chat is left. */
export function useModelMenu({
  mid,
  paneId,
  kind,
  status,
  up,
  onDone,
}: {
  mid: string
  paneId: string
  kind: string | undefined
  status: AgentStatus
  up: ModelMenu | undefined
  onDone: () => void
}) {
  const t = useI18n()
  const { call } = useSpace()
  const [shown, setShown] = useState<Shown>()
  const [busy, setBusy] = useState(false)
  // Whether the panel was opened here, rather than shown for a menu found up.
  const ours = useRef(false)
  // What is under way, and the showing it is for: once that is over, its keys are no longer wanted.
  const going = useRef<Promise<unknown>>(undefined)
  const showing = useRef(0)
  // The last reading acted on: what it told is over once a key is pressed here.
  const looked = useRef<ModelMenu>(undefined)
  // Seen up on the agent's screen since its last key here.
  const seen = useRef(false)
  const text = useRef((err: unknown) => errorText(t, err))
  text.current = err => errorText(t, err)

  const ioOf = useCallback(
    (live: () => boolean): MenuIo => ({
      read: () => agentScreenVisible(call, mid, paneId),
      send: keys => sendKeys(call, mid, paneId, keys),
      pause: ms => new Promise(done => setTimeout(done, ms)),
      live,
    }),
    [call, mid, paneId],
  )

  const run = useCallback(
    (work: (io: MenuIo, kind: string) => Promise<End>) => {
      if (going.current || !kind) return
      const at = showing.current
      seen.current = false
      const live = () => showing.current === at
      setBusy(true)
      setShown(was => ({ ...(was?.menu ? { menu: was.menu } : {}) }))
      const mine = work(ioOf(live), kind)
        .then(
          end => {
            if (!live()) return
            if ('menu' in end) setShown({ menu: end.menu })
            else if (end.end === 'lost') {
              // Left as it is, to be finished in the terminal.
              ours.current = false
              setShown({ problem: 'lost' })
            } else {
              ours.current = false
              setShown(undefined)
              onDone()
            }
          },
          (err: unknown) => {
            console.error('could not work the model menu of', paneId, err)
            if (live()) setShown(was => ({ ...was, problem: { text: text.current(err) } }))
          },
        )
        .finally(() => {
          // Unless the menu is being left, which goes on from here.
          if (going.current !== mine) return
          going.current = undefined
          setBusy(false)
        })
      going.current = mine
    },
    [kind, paneId, ioOf, onDone],
  )

  /** Backs out of the menu once what is under way is over; one that stays is shown again. */
  const away = useCallback(() => {
    showing.current += 1
    const at = showing.current
    seen.current = false
    ours.current = false
    if (!kind) return
    setBusy(true)
    const after = (going.current ?? Promise.resolve())
      .then(() =>
        leave(
          ioOf(() => true),
          kind,
        ),
      )
      .then(
        ({ end }) => {
          if (end === 'lost' && showing.current === at) setShown({ problem: 'lost' })
        },
        (err: unknown) => {
          console.error('could not leave the model menu of', paneId, err)
          if (showing.current === at) setShown({ problem: { text: text.current(err) } })
        },
      )
      .finally(() => {
        if (going.current !== after) return
        going.current = undefined
        setBusy(false)
        onDone()
      })
    going.current = after
  }, [kind, paneId, ioOf, onDone])

  // Another agent, or the chat left.
  useEffect(
    () => () => {
      if (ours.current) away()
      showing.current += 1
      setShown(undefined)
    },
    [away],
  )

  // As the agent's screen has it: one left up there, by a page closed or in its terminal, is shown;
  // one answered in its terminal is not any more.
  useEffect(() => {
    if (up === looked.current) return
    looked.current = up
    if (going.current) return
    if (up) setShown(was => was ?? { menu: up })
    else if (seen.current) {
      ours.current = false
      setShown(undefined)
    }
    seen.current = !!up
  }, [up])

  /** Whether it could be: not while the agent works or asks, where /model would be typed into that. */
  const open = () => {
    if (!settled(status) || going.current) return false
    ours.current = true
    run((io, of) => openMenu(io, of, () => prompt(call, mid, paneId, '/model')))
    return true
  }
  const close = () => {
    setShown(undefined)
    away()
  }
  const onMenu = (work: (io: MenuIo, kind: string, menu: ModelMenu) => Promise<End>) => {
    const menu = shown?.menu
    if (menu) run((io, of) => work(io, of, menu))
  }

  return {
    /** Undefined while the panel is closed. */
    shown,
    busy,
    /** The menu is or may be up: anything sent to the agent would be typed into it, and its Enter take
     * what is under the cursor, as the default. */
    holds: shown !== undefined || busy || up !== undefined,
    /** Whether the agent's models can be chosen here at all. */
    can: switchesModel(kind),
    open,
    close,
    tap: (row: Row) => onMenu((io, of, menu) => pickRow(io, of, menu, row)),
    take: () => onMenu(commit),
    adjust: (way: 'left' | 'right') => onMenu((io, of, menu) => adjust(io, of, menu, way)),
    more: (way: 'up' | 'down') => onMenu((io, of, menu) => more(io, of, menu, way)),
    search: (words: string) => onMenu((io, of, menu) => search(io, of, menu, words)),
  }
}

export type ModelMenuState = ReturnType<typeof useModelMenu>
