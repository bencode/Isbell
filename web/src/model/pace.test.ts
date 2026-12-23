import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Frame } from './frame'
import { createPacer } from './pace'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

const call = (id: number, m = 'isbell.file.read'): Frame => ({
  header: { t: 'call', id, m, p: {}, mid: 'm' },
})
const key = (id: number): Frame => ({ header: { t: 'data', id, k: 'input', mid: 'm' } })

function paced() {
  const sent: { id: number; at: number }[] = []
  const t0 = Date.now()
  const pacer = createPacer(({ header }) => {
    if ('id' in header) sent.push({ id: header.id, at: Date.now() - t0 })
  })
  return { pacer, sent, ids: () => sent.map(s => s.id) }
}

test('calls past what the relay takes wait their turn, and none is refused', () => {
  const { pacer, sent, ids } = paced()
  for (let i = 0; i < 200; i++) pacer.send(call(i))
  expect(sent).toHaveLength(80)
  vi.advanceTimersByTime(3_000)
  expect(ids()).toEqual(Array.from({ length: 200 }, (_, i) => i))

  // As the relay counts them: 100 at once, and 50 more each second.
  let room = 100
  let last = 0
  for (const { at } of sent) {
    room = Math.min(100, room + ((at - last) / 1000) * 50) - 1
    last = at
    expect(room).toBeGreaterThanOrEqual(0)
  }
})

test('keys, a terminal and a direct link do not wait behind calls', () => {
  const { pacer, ids } = paced()
  for (let i = 0; i < 90; i++) pacer.send(call(i))
  pacer.send(key(100))
  pacer.send(call(101, 'isbell.terminal'))
  pacer.send(call(102, 'isbell.rtc.offer'))
  expect(ids().slice(80)).toEqual([100, 101, 102])
})

test('a new connection starts with all its room, and without the calls of the one before', () => {
  const { pacer, ids } = paced()
  for (let i = 0; i < 90; i++) pacer.send(call(i))
  pacer.reset()
  pacer.send(call(200))
  expect(ids().slice(80)).toEqual([200])
  vi.advanceTimersByTime(3_000)
  expect(ids()).toHaveLength(81)
})
