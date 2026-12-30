// How a chat goes along with what comes in, whatever it scrolls in: it follows while at its end and
// says so while scrolled up, and what was sent shows at once, until the record has it.

import { type RefObject, useCallback, useLayoutEffect, useRef, useState } from 'react'
import type { ChatLog } from '../../core/chat-log'
import { type Sent, unrecorded } from '../../model/chat/sent'

/** `scroller`: what scrolls, the same element for the hook's life; its owner calls `onScrolled` as it
 * does. `asking`: the agent waits for an answer. */
export function useChatFollow(scroller: RefObject<HTMLElement | null>, log: ChatLog, asking: boolean) {
  const [sent, setSent] = useState<Sent[]>([])
  const pending = unrecorded(sent, log.turns)
  const waits = pending.length
  const pinned = useRef(true)
  const [unseen, setUnseen] = useState(false)
  // A chat left at its end shows what came in meanwhile: the record read further (earlier turns read
  // before it are no news), what was sent, the agent asking. Shown again from behind something else
  // this runs with nothing new, which is not to be announced.
  const known = useRef({ end: log.end, waits, asking })
  useLayoutEffect(() => {
    const el = scroller.current
    const was = known.current
    known.current = { end: log.end, waits, asking }
    if (!el || (!log.end && !waits && !asking)) return
    if (pinned.current) el.scrollTop = el.scrollHeight
    else if (was.end !== log.end || was.waits < waits || was.asking !== asking) setUnseen(true)
  }, [scroller, log.end, waits, asking])

  // Turns read above what shows leave it as far from the end: the browser does not always hold it.
  // Measured as they come in, before they show, for what was folded or came in below since the last
  // scroll; while hidden there is only the last scroll to go by.
  const fromEnd = useRef(0)
  const read = useRef({ end: log.end, turns: log.turns })
  if (scroller.current && read.current.turns !== log.turns)
    fromEnd.current = scroller.current.scrollHeight - scroller.current.scrollTop
  useLayoutEffect(() => {
    const el = scroller.current
    const was = read.current
    read.current = { end: log.end, turns: log.turns }
    if (el && was.turns && was.turns !== log.turns && was.end === log.end)
      el.scrollTop = el.scrollHeight - fromEnd.current
  }, [scroller, log.end, log.turns])

  const onScrolled = useCallback(() => {
    const el = scroller.current
    if (!el) return
    fromEnd.current = el.scrollHeight - el.scrollTop
    pinned.current = fromEnd.current - el.clientHeight < 24
    if (pinned.current) setUnseen(false)
  }, [scroller])

  const toEnd = () => {
    const el = scroller.current
    el?.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
  }

  /** Shows what is being sent. What it returns is told whether that went: what did not is taken off. */
  const onSent = (text: string) => {
    // Sent ends at the bottom, to see it go in.
    pinned.current = true
    const last = log.turns?.at(-1)
    // A turn whose question is not read yet is named anew once it is: none to tell by.
    const after = !log.turns || (last && !last.you) ? undefined : (last?.id ?? null)
    const it: Sent = { text, at: Date.now(), sending: true, after }
    setSent([...pending, it])
    return (went: boolean) =>
      setSent(all =>
        went ? all.map(s => (s === it ? { ...s, sending: false } : s)) : all.filter(s => s !== it),
      )
  }

  return { pending, unseen, onScrolled, toEnd, onSent }
}
