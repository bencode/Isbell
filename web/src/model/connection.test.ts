import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import vectors from '../../../crates/isbell-proto/tests/vectors.json'
import { connect } from './connection'
import { decode, encode, type Header } from './frame'
import { parseKey } from './identity'
import { CallError } from './streams'

const URL = 'wss://relay.test/v1/ws'

/** Stands in for the browser WebSocket: records what is sent, lets the test play the relay. */
class FakeSocket {
  static last: FakeSocket
  static readonly OPEN = 1
  readyState = 0
  binaryType = 'blob'
  sent: Header[] = []
  onmessage: ((e: { data: string | ArrayBuffer }) => void) | null = null
  onclose: ((e: { code: number }) => void) | null = null
  constructor() {
    FakeSocket.last = this
  }
  send(data: string | Uint8Array) {
    this.sent.push(decode(data).header)
  }
  closed = false
  close() {
    this.closed = true
  }
  open() {
    this.readyState = FakeSocket.OPEN
  }
  receive(header: Header) {
    this.onmessage?.({ data: encode({ header }) as string })
  }
}

beforeEach(() => vi.stubGlobal('WebSocket', FakeSocket))
afterEach(() => vi.unstubAllGlobals())

const silent = { status: () => {}, snapshot: () => {}, state: () => {}, presence: () => {} }

test('a call made before the connection is authenticated waits for it', async () => {
  const conn = connect(URL, parseKey(vectors.identity.key), silent)
  const ws = FakeSocket.last
  ws.open()
  // Open but not yet authenticated: the relay would close on any first frame but `auth`.
  const result = conn.call('m1', 'herdr', {}, 1000)
  ws.receive({ t: 'challenge', nonce: 'n', origin: 'wss://relay.test' })
  ws.receive({ t: 'auth_ok', sid: 's', conn: 'c' })
  expect(ws.sent.map(h => h.t)).toEqual(['auth'])

  ws.receive({ t: 'snapshot', machines: [] })
  await vi.waitFor(() => expect(ws.sent.map(h => h.t)).toEqual(['auth', 'call']))
  ws.receive({ t: 'res', id: 1, ok: true, r: 'done' })
  await expect(result).resolves.toBe('done')
  conn.close()
})

test('a call gives up when the connection does not come back in time', async () => {
  vi.useFakeTimers()
  try {
    const conn = connect(URL, parseKey(vectors.identity.key), silent)
    const result = conn.call('m1', 'herdr', {}, 1000)
    const failed = expect(result).rejects.toEqual(new CallError('disconnected', 'not connected to the relay'))
    await vi.advanceTimersByTimeAsync(5_000)
    await failed
    expect(FakeSocket.last.sent).toEqual([])
    conn.close()
  } finally {
    vi.useRealTimers()
  }
})

test('a call on a closed connection fails at once and dials nothing, even mid-backoff', async () => {
  const conn = connect(URL, parseKey(vectors.identity.key), silent)
  const ws = FakeSocket.last
  // Dropped: a retry waits out its backoff.
  ws.onclose?.({ code: 1006 })
  conn.close()
  await expect(conn.call('m1', 'herdr', {}, 1000)).rejects.toEqual(
    new CallError('disconnected', 'not connected to the relay'),
  )
  expect(FakeSocket.last).toBe(ws)
})

const signedIn = (ws: FakeSocket) => {
  ws.open()
  ws.receive({ t: 'snapshot', machines: [] })
}

test('a dial that hangs is given up after ten seconds and tried again, its late end ignored', () => {
  vi.useFakeTimers()
  try {
    const conn = connect(URL, parseKey(vectors.identity.key), silent)
    const hung = FakeSocket.last
    vi.advanceTimersByTime(10_999)
    expect(FakeSocket.last).toBe(hung)
    vi.advanceTimersByTime(1)
    const next = FakeSocket.last
    expect(next).not.toBe(hung)
    expect(hung.closed).toBe(true)
    hung.onclose?.({ code: 1006 })
    signedIn(next)
    vi.advanceTimersByTime(60_000)
    expect(FakeSocket.last).toBe(next)
    conn.close()
  } finally {
    vi.useRealTimers()
  }
})

test('dialing anew drops a connection that looks fine, and what was in flight on it', async () => {
  const conn = connect(URL, parseKey(vectors.identity.key), silent)
  const dead = FakeSocket.last
  signedIn(dead)
  const lost = conn.call('m1', 'herdr', {}, 60_000)
  await vi.waitFor(() => expect(dead.sent.map(h => h.t)).toEqual(['call']))
  conn.redial()
  await expect(lost).rejects.toEqual(new CallError('disconnected', 'lost the connection to the relay'))
  const next = FakeSocket.last
  expect(next).not.toBe(dead)
  expect(dead.closed).toBe(true)

  const result = conn.call('m1', 'herdr', {}, 1000)
  signedIn(next)
  dead.onclose?.({ code: 1006 })
  await vi.waitFor(() => expect(next.sent.map(h => h.t)).toEqual(['call']))
  next.receive({ t: 'res', id: 2, ok: true, r: 'done' })
  await expect(result).resolves.toBe('done')
  conn.close()
})

test('dialing anew while a retry waits dials once', () => {
  vi.useFakeTimers()
  try {
    const conn = connect(URL, parseKey(vectors.identity.key), silent)
    FakeSocket.last.onclose?.({ code: 1006 })
    conn.redial()
    const next = FakeSocket.last
    signedIn(next)
    vi.advanceTimersByTime(60_000)
    expect(FakeSocket.last).toBe(next)
    conn.close()
    conn.redial()
    expect(FakeSocket.last).toBe(next)
  } finally {
    vi.useRealTimers()
  }
})

test('closed while dialing, it does not dial again once the limit passes', () => {
  vi.useFakeTimers()
  try {
    const conn = connect(URL, parseKey(vectors.identity.key), silent)
    const only = FakeSocket.last
    conn.close()
    vi.advanceTimersByTime(60_000)
    expect(FakeSocket.last).toBe(only)
  } finally {
    vi.useRealTimers()
  }
})

const noted = () => {
  const lines: string[] = []
  const conn = connect(URL, parseKey(vectors.identity.key), { ...silent, note: line => lines.push(line) })
  // What there is since the last look.
  return { conn, taken: () => lines.splice(0) }
}

test('what becomes of the connection is noted, by times, counts and codes', () => {
  vi.useFakeTimers()
  try {
    const { conn, taken } = noted()
    expect(taken()).toEqual([
      expect.stringMatching(/^start: \d+ ms after the page was opened$/),
      'dial, 0 failed before',
    ])
    vi.advanceTimersByTime(275)
    signedIn(FakeSocket.last)
    expect(taken()).toEqual(['open: 275 ms after the dial'])

    FakeSocket.last.onclose?.({ code: 1006 })
    vi.advanceTimersByTime(11_000)
    expect(taken()).toEqual([
      'dropped: close 1006; dialing in 1.0 seconds',
      'dial, 1 failed before',
      'dropped: dial_timeout; dialing in 2.0 seconds',
    ])
    conn.close()
    vi.advanceTimersByTime(60_000)
    expect(taken()).toEqual([])
  } finally {
    vi.useRealTimers()
  }
})

test('after the page or the network came back, the first answer of a machine is noted, once', () => {
  vi.useFakeTimers()
  try {
    const { conn, taken } = noted()
    signedIn(FakeSocket.last)
    // One already open: no dial.
    conn.reconnectNow()
    taken()
    vi.advanceTimersByTime(40)
    FakeSocket.last.receive({ t: 'res', id: 1, ok: true, r: '/home/me/secret' })
    FakeSocket.last.receive({ t: 'res', id: 2, ok: true, r: '' })
    expect(taken()).toEqual(['first answer from a machine, 40 ms after the check'])

    conn.redial()
    vi.advanceTimersByTime(100)
    FakeSocket.last.open()
    FakeSocket.last.receive({ t: 'challenge', nonce: 'n', origin: 'wss://relay.test' })
    FakeSocket.last.receive({ t: 'auth_ok', sid: 's', conn: 'c' })
    signedIn(FakeSocket.last)
    vi.advanceTimersByTime(20)
    FakeSocket.last.receive({ t: 'res', id: 3, ok: true, r: '' })
    expect(taken()).toEqual([
      'dial, 0 failed before',
      'open: 100 ms after the dial, 100 ms after the check',
      'first answer from a machine, 120 ms after the check',
    ])
    conn.close()
  } finally {
    vi.useRealTimers()
  }
})

test('a refused key is noted, without the key', () => {
  const { taken } = noted()
  taken()
  FakeSocket.last.onclose?.({ code: 4003 })
  expect(taken()).toEqual(['dropped: the relay refused the key'])
})
