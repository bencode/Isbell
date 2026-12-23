// Keeps what a page sends the relay within what the relay takes from one connection: past that it
// refuses calls and ends streams (isbell-relay's conn/limit.rs). A page reads much at once as it
// opens, all of it over the relay until a direct link is open.

import type { Frame } from './frame'

/** The relay takes 50 messages a second, and 100 at once after a quiet spell. Kept under both, as
 * messages sent apart may arrive together, and what does not wait needs room. */
const PER_SECOND = 45
const BURST = 80

/** Calls the user waits on, or the calls after them do: these never wait for others. */
const AT_ONCE = new Set(['isbell.terminal', 'isbell.rtc.offer'])

export type Pacer = {
  /** Sends a call in its turn, once there is room, and anything else, as a terminal's keys, at once. */
  send: (frame: Frame) => void
  /** For a new connection: forgets the calls still waiting, which failed with the one before. */
  reset: () => void
}

export function createPacer(send: (frame: Frame) => void): Pacer {
  let room = BURST
  let at = Date.now()
  let waiting: Frame[] = []
  let timer: ReturnType<typeof setTimeout> | undefined

  /** Takes room for one message; less than none when it could not wait. */
  const sendNow = (frame: Frame) => {
    room -= 1
    send(frame)
  }
  const refill = () => {
    const now = Date.now()
    room = Math.min(BURST, room + ((now - at) / 1000) * PER_SECOND)
    at = now
  }
  const flush = () => {
    timer = undefined
    refill()
    while (room >= 1) {
      const next = waiting.shift()
      if (!next) return
      sendNow(next)
    }
    if (waiting.length) timer = setTimeout(flush, Math.ceil(((1 - room) / PER_SECOND) * 1000))
  }

  return {
    send: frame => {
      const h = frame.header
      if (h.t === 'call' && !AT_ONCE.has(h.m)) {
        waiting.push(frame)
        if (timer === undefined) flush()
        return
      }
      refill()
      sendNow(frame)
    },
    reset: () => {
      clearTimeout(timer)
      timer = undefined
      waiting = []
      room = BURST
      at = Date.now()
    },
  }
}
