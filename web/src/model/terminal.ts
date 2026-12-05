// A terminal on a machine: an `isbell.terminal` stream in control mode. Output is granted back
// as it reaches the screen, so a slow screen slows the machine instead of piling up.

import type { Space, Via } from './space'
import { CallError, WINDOW } from './streams'
import type { Pointer } from './term-pointer'

export type TerminalEvents = {
  /** Call `done` once the bytes are on screen. */
  output: (bytes: Uint8Array, done: () => void) => void
  size: (cols: number, rows: number) => void
  end: (error?: CallError) => void
}

export type Terminal = {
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
const utf8 = new TextEncoder()

export async function openTerminal(
  space: Space,
  mid: string,
  paneId: string,
  size: { cols: number; rows: number },
  events: TerminalEvents,
): Promise<Terminal> {
  let shown = { cols: 0, rows: 0 }
  let sent = size
  let timer: ReturnType<typeof setInterval> | undefined
  let batch: Uint8Array[] = []
  let flush: ReturnType<typeof setTimeout> | undefined
  /** The wheel turned within a batch, one way, to go as one frame. */
  let turned: Extract<Pointer, { type: 'scroll' }> | undefined
  let turnedFlush: ReturnType<typeof setTimeout> | undefined

  const stop = () => {
    clearInterval(timer)
    clearTimeout(flush)
    clearTimeout(turnedFlush)
  }
  const { result, stream, via } = await space.openStream(
    mid,
    'isbell.terminal',
    // herdr lets one client hold a terminal: the last to open it has it, from another screen or from
    // a connection lost that still holds it until the gateway gives up on it.
    { target: paneId, mode: 'control', ...size, takeover: true },
    OPEN_TIMEOUT_MS,
    {
      data: ({ cols, rows, body }) => {
        if (cols && rows && (cols !== shown.cols || rows !== shown.rows)) {
          shown = { cols, rows }
          events.size(cols, rows)
        }
        if (body.length) events.output(body, () => stream.consumed(body.length))
      },
      end: error => {
        stop()
        events.end(error && new CallError(error.code, error.msg))
      },
    },
  )
  stream.grant(WINDOW)
  timer = setInterval(() => stream.send('ping'), PING_EVERY_MS)

  const sendPointer = (pointer: Pointer) =>
    stream.send('pointer', undefined, utf8.encode(JSON.stringify(pointer)))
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
    stream.send('input', undefined, bytes)
  }
  /** What waits for its batch goes first, in the order it came: keys and the wheel never meet in a
   * batch, as each sends the other's first. */
  const pointer = (p: Pointer) => {
    send()
    if (p.type === 'mouse' || via !== 'relay') {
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
      sendTurned()
      batch.push(bytes)
      if (via !== 'relay') send()
      else flush ??= setTimeout(send, INPUT_BATCH_MS)
    },
    resize: (cols, rows) => {
      if (cols === sent.cols && rows === sent.rows) return
      sent = { cols, rows }
      stream.send('resize', sent)
    },
    ...(takesPointer(result) && { pointer }),
    close: () => {
      stop()
      send()
      stream.close()
    },
  }
}

/** A gateway that takes clicks and the wheel says so; one before it would drop its link at one. */
const takesPointer = (result: unknown) =>
  typeof result === 'object' && result !== null && (result as { pointer?: unknown }).pointer === true

const concat = (parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const part of parts) {
    out.set(part, at)
    at += part.length
  }
  return out
}
