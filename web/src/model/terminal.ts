// A terminal on a machine: an `isbell.terminal` stream in control mode. Output is granted back
// as it reaches the screen, so a slow screen slows the machine instead of piling up. One opened over
// the relay moves to the machine's direct link once that is open and the user pauses.

import type { Space, Via } from './space'
import { CallError, type Opened, WINDOW } from './streams'
import type { Pointer } from './term-pointer'

export type TerminalEvents = {
  /** Call `done` once the bytes are on screen. */
  output: (bytes: Uint8Array, done: () => void) => void
  size: (cols: number, rows: number) => void
  end: (error?: CallError) => void
  /** The way it goes from now on, once it moved to a direct link. */
  via: (via: Via) => void
}

export type Terminal = {
  /** The way it was opened; `TerminalEvents.via` tells when that changes. */
  via: Via
  input: (bytes: Uint8Array) => void
  resize: (cols: number, rows: number) => void
  /** A click or a turn of the wheel; there only where the machine's gateway takes them. */
  pointer?: (pointer: Pointer) => void
  /** Detaches; the pane stays in herdr. */
  close: () => void
}

const OPEN_TIMEOUT_MS = 50_000
/** The gateway ends a terminal that hears nothing for 45s. */
const PING_EVERY_MS = 15_000
/** Every keystroke is a frame, and the relay allows 50 a second; typing is sent in batches. */
const INPUT_BATCH_MS = 30
/** It moves only once nothing was typed for this long, so as not to hold keys while they are typed. */
const QUIET_MS = 1_000
/** What is typed while it moves waits this long at most. */
const MOVE_TIMEOUT_MS = 5_000
const utf8 = new TextEncoder()

/** A stream on the pane; once `dropped`, what it still says is not heard. */
type Attached = Opened & { via: Via; dropped: boolean; ended?: Ended }
/** How a stream ended. */
type Ended = { error: CallError | undefined }
type Typed = { k: 'input'; body: Uint8Array } | { k: 'pointer'; pointer: Pointer }

export async function openTerminal(
  space: Space,
  mid: string,
  paneId: string,
  size: { cols: number; rows: number },
  events: TerminalEvents,
): Promise<Terminal> {
  let shown = { cols: 0, rows: 0 }
  let sent = size
  let batch: Uint8Array[] = []
  let flush: ReturnType<typeof setTimeout> | undefined
  /** The wheel turned within a batch, one way, to go as one frame. */
  let turned: Extract<Pointer, { type: 'scroll' }> | undefined
  let turnedFlush: ReturnType<typeof setTimeout> | undefined
  /** While it moves: what was typed since, in order, for the stream it ends up on. */
  let held: Typed[] | undefined
  /** The stream in use ended while it was moving to another. */
  let lost: Ended | undefined
  let typedAt = Number.NEGATIVE_INFINITY // As performance.now(), which no change of the clock moves.
  let quiet: ReturnType<typeof setTimeout> | undefined
  /** Waiting to hear that what was typed has arrived, before it moves. */
  let checking = false
  let over = false
  let timer: ReturnType<typeof setInterval> | undefined
  let stopHearing = () => {}

  const stop = () => {
    over = true
    stopHearing()
    clearInterval(timer)
    clearTimeout(quiet)
    clearTimeout(flush)
    clearTimeout(turnedFlush)
  }
  const finish = ({ error }: Ended) => {
    stop()
    events.end(error)
  }

  const attach = async (transport: 'auto' | 'direct', timeoutMs: number): Promise<Attached> => {
    let on: Attached | undefined
    let ended: Ended | undefined
    const opened = await space.openStream(
      mid,
      'isbell.terminal',
      // herdr lets one client hold a terminal: the last to open it has it, from another screen or
      // from a connection lost that still holds it until the gateway gives up on it.
      { target: paneId, mode: 'control', ...sent, takeover: true },
      timeoutMs,
      {
        data: ({ cols, rows, body }) => {
          if (on?.dropped) return
          if (cols && rows && (cols !== shown.cols || rows !== shown.rows)) {
            shown = { cols, rows }
            events.size(cols, rows)
          }
          if (body.length) events.output(body, () => on?.stream.consumed(body.length))
        },
        end: error => {
          ended = { error: error && new CallError(error.code, error.msg) }
          // Not opened yet: whoever opens it sees it ended.
          if (!on || on.dropped) return
          if (held) lost = ended
          else finish(ended)
        },
      },
      transport,
    )
    on = { ...opened, dropped: false, ...(ended && { ended }) }
    return on
  }

  let current = await attach('auto', OPEN_TIMEOUT_MS)
  const { result, via } = current
  // The gateway holds the screen until it has credit, so nothing comes before this.
  current.stream.grant(WINDOW)
  timer = setInterval(() => current.stream.send('ping'), PING_EVERY_MS)

  const put = (typed: Typed) =>
    current.stream.send(
      typed.k,
      undefined,
      typed.k === 'input' ? typed.body : utf8.encode(JSON.stringify(typed.pointer)),
    )
  const out = (typed: Typed) => {
    if (held) held = hold(held, typed)
    else put(typed)
  }

  /** Whether all sent over the relay so far has arrived: what comes after the direct link has taken the
   * pane is lost, and a slow relay may take longer than any pause. */
  const arrived = () =>
    space
      .relayCall(
        mid,
        'herdr',
        { method: 'pane.read', params: { pane_id: paneId, source: 'visible', lines: 1 } },
        OPEN_TIMEOUT_MS,
      )
      .then(
        () => true,
        (err: unknown) => {
          console.warn('the terminal stays on the relay, which did not answer', mid, paneId, err)
          return false
        },
      )

  /** Takes the pane over the direct link, once the user pauses and what they typed has arrived. The
   * stream left is dropped before the new one has credit, so its last output never lands on the new
   * one's first, whole screen. */
  const move = async (): Promise<void> => {
    clearTimeout(quiet)
    if (over || checking || held || current.via !== 'relay') return
    const wait = typedAt + QUIET_MS - performance.now()
    if (wait > 0) {
      quiet = setTimeout(move, wait)
      return
    }
    const last = typedAt
    checking = true
    const ready = await arrived()
    checking = false
    if (!ready || over) return
    // Typed meanwhile, which went over the relay too.
    if (typedAt !== last) return move()
    held = []
    const from = sent
    const next = await attach('direct', MOVE_TIMEOUT_MS).catch((err: unknown) => {
      console.warn('the terminal stays on the relay', mid, paneId, err)
      return undefined
    })
    const moved = next !== undefined && !next.ended
    if (moved) {
      current.dropped = true
      current.stream.close()
      current = next
      lost = undefined
      next.stream.grant(WINDOW)
    }
    if (sent !== from) current.stream.send('resize', sent)
    const typed = held
    held = undefined
    typed.forEach(put)
    if (over) current.stream.close()
    else if (lost) finish(lost)
    else if (moved) {
      stopHearing()
      events.via(next.via)
    }
  }
  if (current.ended) finish(current.ended)
  else if (via === 'relay') {
    stopHearing = space.onDirect(mid, () => void move())
    // It may have opened while the relay's stream did.
    if (space.directStatus(mid).state === 'open') void move()
  }

  const sendPointer = (pointer: Pointer) => out({ k: 'pointer', pointer })
  const sendTurned = () => {
    clearTimeout(turnedFlush)
    turnedFlush = undefined
    if (turned) sendPointer(turned)
    turned = undefined
  }
  const send = () => {
    clearTimeout(flush)
    flush = undefined
    if (!batch.length) return
    const bytes = concat(batch)
    batch = []
    out({ k: 'input', body: bytes })
  }
  /** What waits for its batch goes first, in the order it came: keys and the wheel never meet in a
   * batch, as each sends the other's first. */
  const pointer = (p: Pointer) => {
    typedAt = performance.now()
    send()
    if (p.type === 'mouse' || current.via !== 'relay') {
      sendTurned()
      sendPointer(p)
      return
    }
    if (turned && turned.direction !== p.direction) sendTurned()
    turned = turned ? { ...p, lines: turned.lines + p.lines } : p
    turnedFlush ??= setTimeout(sendTurned, INPUT_BATCH_MS)
  }
  return {
    via,
    input: bytes => {
      typedAt = performance.now()
      sendTurned()
      batch.push(bytes)
      if (current.via !== 'relay') send()
      else flush ??= setTimeout(send, INPUT_BATCH_MS)
    },
    resize: (cols, rows) => {
      if (cols === sent.cols && rows === sent.rows) return
      sent = { cols, rows }
      // The stream it moves to is told once it is there.
      if (!held) current.stream.send('resize', sent)
    },
    ...(takesPointer(result) && { pointer }),
    close: () => {
      stop()
      send()
      // While it moves, the move closes it, once what was typed has gone.
      if (!held) current.stream.close()
    },
  }
}

/** A gateway that takes clicks and the wheel says so; one before it would drop its link at one. */
const takesPointer = (result: unknown) =>
  typeof result === 'object' && result !== null && (result as { pointer?: unknown }).pointer === true

/** Adds to what is held, as one frame with the last where they go together: all of it goes out at
 * once, and the relay ends a stream that sends it too many. */
const hold = (held: Typed[], next: Typed): Typed[] => {
  const last = held.at(-1)
  if (last?.k === 'input' && next.k === 'input')
    return [...held.slice(0, -1), { k: 'input', body: concat([last.body, next.body]) }]
  if (last?.k === 'pointer' && next.k === 'pointer') {
    const [a, b] = [last.pointer, next.pointer]
    if (a.type === 'scroll' && b.type === 'scroll' && a.direction === b.direction)
      return [...held.slice(0, -1), { k: 'pointer', pointer: { ...b, lines: a.lines + b.lines } }]
  }
  return [...held, next]
}

const concat = (parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const part of parts) {
    out.set(part, at)
    at += part.length
  }
  return out
}
