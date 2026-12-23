// A chat that scrolls with the page on a phone: remembers per history entry whether it was left at
// the bottom or at a turn, restores once when the record first loads (and when shown again from
// behind the terminal or files), opens at its end on a new visit, and stays still as earlier turns
// come in above.

import { useEffect, useLayoutEffect, useRef } from 'react'
import { useLocation } from 'react-router'
import type { ChatLog } from '../../core/chat-log'
import { useChatFollow } from '../../features/session/use-chat-follow'

const PAGE = { current: typeof document === 'undefined' ? null : document.documentElement }
const KEY_PREFIX = 'isbell.chat.place:'
const AT_END_PX = 24

export type Place = { bottom: true } | { turn: string; top: number }

export const placeKey = (key: string, pathname: string) => `${KEY_PREFIX}${key}:${pathname}`

export function readPlace(storageKey: string, storage?: Pick<Storage, 'getItem'>): Place | undefined {
  try {
    const raw = (storage ?? sessionStorage).getItem(storageKey)
    if (!raw) return undefined
    const v = JSON.parse(raw) as unknown
    if (!v || typeof v !== 'object') return undefined
    if ('bottom' in v && v.bottom === true) return { bottom: true }
    if (
      'turn' in v &&
      typeof v.turn === 'string' &&
      v.turn.length > 0 &&
      'top' in v &&
      typeof v.top === 'number' &&
      Number.isFinite(v.top)
    )
      return { turn: v.turn, top: v.top }
  } catch (err) {
    // Blocked storage or a corrupt entry: as a fresh visit.
    console.warn('could not read where the chat was left', err)
  }
  return undefined
}

let warned = false

export function writePlace(storageKey: string, place: Place, storage?: Pick<Storage, 'setItem'>) {
  try {
    ;(storage ?? sessionStorage).setItem(storageKey, JSON.stringify(place))
  } catch (err) {
    // Full or blocked storage: the place in memory still works.
    // Said once: this is called with every scroll.
    if (!warned) console.warn('could not keep where the chat is', err)
    warned = true
  }
}

export type TurnNode = {
  dataset: { turnId?: string }
  getBoundingClientRect: () => { top: number; bottom: number }
  scrollIntoView: (options: ScrollIntoViewOptions) => void
}

export type PageBox = { scrollTop: number; scrollHeight: number; clientHeight: number }

export function capturePlace(
  page: PageBox,
  turns: Iterable<Pick<TurnNode, 'dataset' | 'getBoundingClientRect'>>,
  topEdge = 0,
): Place | undefined {
  if (page.scrollHeight - page.scrollTop - page.clientHeight < AT_END_PX) return { bottom: true }
  for (const node of turns) {
    const id = node.dataset.turnId
    if (!id) continue
    const rect = node.getBoundingClientRect()
    if (rect.bottom > topEdge + 1) return { turn: id, top: Math.round(rect.top) }
  }
  return undefined
}

/** Whether the place is the end, or a turn already read. `start` names whichever turn is cut where the
 * reading begins, so it is not told until that is over. */
export const holdsPlace = (turns: readonly { id: string }[], place: Place | undefined) =>
  !place || 'bottom' in place || (place.turn !== 'start' && turns.some(turn => turn.id === place.turn))

export function restorePlace(page: PageBox, turns: Iterable<TurnNode>, place: Place | undefined) {
  if (!place || 'bottom' in place) {
    page.scrollTop = page.scrollHeight
    return
  }
  for (const node of turns) {
    if (node.dataset.turnId !== place.turn) continue
    node.scrollIntoView({ block: 'start', behavior: 'instant' })
    const delta = node.getBoundingClientRect().top - place.top
    if (delta) page.scrollTop += delta
    return
  }
  // Saved turn is earlier than the loaded tail: stay at the top next to "Show earlier".
  page.scrollTop = 0
}

export type HistoryEntry = { storageKey: string; pathname: string; idx: number | undefined }

/** In-place `replace` (Terminal toggle, `?from=` strip, unpinning) mints a new `location.key` while
 * keeping `history.state.idx`; `<Routes location={behind}>` hardcodes `useNavigationType()` to
 * `'POP'`, so `idx` is what tells it apart from a fresh `PUSH` or `POP` to another entry. */
export const isInPlaceReplace = (prev: HistoryEntry, next: HistoryEntry) =>
  prev.pathname === next.pathname && next.idx !== undefined && next.idx === prev.idx

const historyIdx = (): number | undefined => {
  if (typeof window === 'undefined') return undefined
  const idx = (window.history.state as { idx?: unknown } | null)?.idx
  return typeof idx === 'number' ? idx : undefined
}

const turnNodes = () => document.querySelectorAll<HTMLElement>('[data-turn-id]')
const headerBottom = () => Math.max(0, document.querySelector('header')?.getBoundingClientRect().bottom ?? 0)

export function usePageChat(log: ChatLog, asking: boolean) {
  const { key, pathname } = useLocation()
  // Put back as the chat shows again, before it goes to the end if left there: all there is to go by
  // where no record can be read.
  const top = useRef(0)
  useLayoutEffect(() => {
    if (PAGE.current) PAGE.current.scrollTop = top.current
  }, [])
  const follow = useChatFollow(PAGE, log, asking)
  const { onScrolled } = follow
  const storageKey = placeKey(key, pathname)
  const entryRef = useRef<HistoryEntry | undefined>(undefined)
  const place = useRef<Place | undefined>(undefined)
  const restored = useRef(false)

  useLayoutEffect(() => {
    const next: HistoryEntry = { storageKey, pathname, idx: historyIdx() }
    const prev = entryRef.current
    if (prev?.storageKey === storageKey) return
    entryRef.current = next
    if (prev && isInPlaceReplace(prev, next)) {
      if (restored.current && place.current) writePlace(storageKey, place.current)
      return
    }
    place.current = readPlace(storageKey)
    restored.current = false
  }, [storageKey, pathname])

  // Restore once when the record first loads (after `useChatFollow`, so a saved mid-chat turn
  // overrides its initial jump to the end and `onScrolled` unpins it).
  useLayoutEffect(() => {
    const page = PAGE.current
    if (!page || !log.turns || restored.current) return
    // More is to be read, which may hold the turn left at.
    if ((log.paging || log.error) && !holdsPlace(log.turns, place.current)) return
    restored.current = true
    restorePlace(page, turnNodes(), place.current)
    onScrolled()
    place.current = capturePlace(page, turnNodes(), headerBottom()) ?? place.current ?? { bottom: true }
    writePlace(storageKey, place.current)
  }, [log.turns, log.paging, log.error, storageKey, onScrolled])

  // When hidden by <Activity> (Terminal or Files) and shown again, restore the kept place.
  useLayoutEffect(
    () => () => {
      restored.current = false
    },
    [],
  )

  useEffect(() => {
    const scrolled = () => {
      if (!PAGE.current) return
      top.current = PAGE.current.scrollTop
      onScrolled()
      if (!restored.current) return
      const current = capturePlace(PAGE.current, turnNodes(), headerBottom())
      if (!current) return
      place.current = current
      writePlace(storageKey, current)
    }
    // Touched while the turn left at is still to be read: the page is not taken back there any more.
    const touched = () => {
      if (turnNodes().length) restored.current = true
    }
    window.addEventListener('scroll', scrolled, { passive: true })
    window.addEventListener('touchstart', touched, { passive: true })
    window.addEventListener('wheel', touched, { passive: true })
    return () => {
      window.removeEventListener('scroll', scrolled)
      window.removeEventListener('touchstart', touched)
      window.removeEventListener('wheel', touched)
    }
  }, [onScrolled, storageKey])

  return { follow, earlier: log.earlier }
}
