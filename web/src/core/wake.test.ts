import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { reconnectOnReturn } from './wake'

const device = vi.hoisted(() => ({ PHONE: true }))
vi.mock('../utils/phone', () => device)

const page = Object.assign(new EventTarget(), { visibilityState: 'visible' })
const turn = (to: 'visible' | 'hidden') => {
  page.visibilityState = to
  page.dispatchEvent(new Event('visibilitychange'))
}
const away = (ms: number) => {
  turn('hidden')
  vi.advanceTimersByTime(ms)
  turn('visible')
}

let done: string[]
let stop: () => void
const start = () => {
  done = []
  stop = reconnectOnReturn(
    { redial: () => done.push('redial'), reconnectNow: () => done.push('reconnectNow') },
    () => done.push('woken'),
  )
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('document', page)
  vi.stubGlobal('window', new EventTarget())
  device.PHONE = true
  page.visibilityState = 'visible'
  start()
})
afterEach(() => {
  stop()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

test('a phone dials anew after more than ten seconds away, each time counted by itself', () => {
  away(10_001)
  away(10_000)
  expect(done).toEqual(['redial', 'woken', 'reconnectNow', 'woken'])
})

test('a computer never does, however long the tab was in the background', () => {
  device.PHONE = false
  away(3_600_000)
  expect(done).toEqual(['reconnectNow', 'woken'])
})

test('a page opened in the background counts from then', () => {
  stop()
  page.visibilityState = 'hidden'
  start()
  vi.advanceTimersByTime(10_001)
  turn('visible')
  expect(done).toEqual(['redial', 'woken'])
})

test('online again: reconnects at once, but not while hidden', () => {
  window.dispatchEvent(new Event('online'))
  page.visibilityState = 'hidden'
  window.dispatchEvent(new Event('online'))
  expect(done).toEqual(['reconnectNow', 'woken'])
})
