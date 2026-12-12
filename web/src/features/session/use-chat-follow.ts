// How a chat goes along with what comes in, whatever it scrolls in: it follows while at its end and
// says so while scrolled up, and what was sent shows at once, until the record has it.

import { type RefObject, useCallback, useLayoutEffect, useRef, useState } from 'react'
import type { ChatLog } from '../../core/chat-log'
import { type Sent, unrecorded } from '../../model/chat/sent'

const isDocScroller = (el: HTMLElement) => el === document.documentElement || el === document.body

/** Current vertical scroll offset; for the document scroller, uses `window.scrollY`. */
export function scrollTopOf(el: HTMLElement): number {
  return isDocScroller(el) ? window.scrollY : el.scrollTop
}

/** Visible viewport height; for the document scroller on mobile Safari, uses `window.innerHeight`
 * so dynamic toolbar height does not diverge from `documentElement.clientHeight`. */
export function viewportHeightOf(el: HTMLElement): number {
  return isDocScroller(el) ? window.innerHeight : el.clientHeight
}

/** Whether `el` is scrolled within `threshold` pixels of its end. */
export function isNearBottom(el: HTMLElement, threshold = 24): boolean {
  return el.scrollHeight - scrollTopOf(el) - viewportHeightOf(el) < threshold
}

/** Scrolls `el` to its end; instant by default, smooth when asked. Passes `el.scrollHeight`
 * directly so the browser clamps to the exact bottom even during Safari toolbar transitions. */
export function scrollToEnd(el: HTMLElement, behavior: ScrollBehavior = 'instant') {
  if (isDocScroller(el)) {
    if (behavior === 'smooth') window.scrollTo({ top: el.scrollHeight, behavior })
    else window.scrollTo(0, el.scrollHeight)
  } else if (behavior === 'smooth') {
    el.scrollTo({ top: el.scrollHeight, behavior })
  } else {
    el.scrollTop = el.scrollHeight
  }
}

export type ChatFollowOptions = {
  /** Whether the chat begins pinned to its end (false when restoring an unpinned scroll spot). */
  initialPinned?: boolean
  /** Runs right after a programmatic jump to the end so callers tracking scroll position stay in sync. */
  onAutoScroll?: () => void
  /** Observe content height changes while pinned so async UI (footer, asking dock, images) stays at the end. */
  observe?: boolean
  /** Extra guard before ResizeObserver auto-scrolls (e.g. mobile page-scroll lock). */
  canAutoScroll?: () => boolean
}

/** `scroller`: what scrolls, the same element for the hook's life; its owner calls `onScrolled` as it
 * does. `asking`: the agent waits for an answer. */
export function useChatFollow(
  scroller: RefObject<HTMLElement | null>,
  log: ChatLog,
  asking: boolean,
  options?: ChatFollowOptions,
) {
  const [sent, setSent] = useState<Sent[]>([])
  const pending = unrecorded(sent, log.turns)
  const waits = pending.length
  const pinned = useRef(options?.initialPinned ?? true)
  const [unseen, setUnseen] = useState(false)
  const onAutoScrollRef = useRef(options?.onAutoScroll)
  onAutoScrollRef.current = options?.onAutoScroll
  const canAutoScrollRef = useRef(options?.canAutoScroll)
  canAutoScrollRef.current = options?.canAutoScroll
  const observe = options?.observe ?? false

  const pinToEnd = useCallback(() => {
    const el = scroller.current
    if (!el) return
    scrollToEnd(el)
    onAutoScrollRef.current?.()
  }, [scroller])

  const isPinned = useCallback(() => pinned.current, [])

  // A chat left at its end shows what came in meanwhile: the record read further (earlier turns read
  // before it are no news), what was sent, the agent asking. Shown again from behind something else
  // this runs with nothing new, which is not to be announced; initial load after restoring a saved
  // unpinned spot (`was.end === 0`) is not new content either.
  const known = useRef({ end: log.end, waits, asking })
  useLayoutEffect(() => {
    const el = scroller.current
    const was = known.current
    known.current = { end: log.end, waits, asking }
    if (!el || (!log.end && !waits && !asking)) return
    if (pinned.current) pinToEnd()
    else if ((was.end > 0 && was.end !== log.end) || was.waits !== waits || was.asking !== asking)
      setUnseen(true)
  }, [scroller, log.end, waits, asking, pinToEnd])

  // Keep a pinned chat glued to the bottom when async layout (footer status, asking banner, images)
  // grows height after `log.end` has settled; never touch scroll when the user scrolled up.
  const hasContent = Boolean(log.end || waits || asking)
  useLayoutEffect(() => {
    if (!observe || !hasContent || typeof ResizeObserver === 'undefined') return
    const el = scroller.current
    const target = el ? (isDocScroller(el) ? document.body : el.firstElementChild) : null
    if (!target) return
    const ro = new ResizeObserver(() => {
      if (!pinned.current) return
      if (document.visibilityState !== 'visible') return
      if (canAutoScrollRef.current && !canAutoScrollRef.current()) return
      pinToEnd()
    })
    ro.observe(target)
    return () => ro.disconnect()
  }, [observe, hasContent, scroller, pinToEnd])

  const onScrolled = useCallback(() => {
    const el = scroller.current
    if (!el) return
    pinned.current = isNearBottom(el)
    if (pinned.current) setUnseen(false)
  }, [scroller])

  const toEnd = () => {
    const el = scroller.current
    if (el) scrollToEnd(el, 'smooth')
  }

  const onSent = (text: string) => {
    // Sent ends at the bottom, to see it go in.
    pinned.current = true
    const after = log.turns ? (log.turns.at(-1)?.id ?? null) : undefined
    setSent([...pending, { text, at: Date.now(), after }])
  }

  return { pending, unseen, onScrolled, toEnd, onSent, isPinned, pinToEnd }
}
