import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { sendLateInput } from './late-input'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

/** A terminal that takes keys as xterm 6 does: a plain key at once, and for 229 whatever the box has
 * gained, or lost, 0 ms later. What comes with no key down it sends itself. */
function fakeTerm() {
  const out: string[] = []
  const heard = new Set<(data: string) => void>()
  const textarea = Object.assign(new EventTarget(), { value: '' })
  const input = (data: string) => {
    out.push(data)
    for (const hear of heard) hear(data)
  }
  let down = false
  textarea.addEventListener('keyup', () => {
    down = false
  })
  textarea.addEventListener('input', e => {
    const { inputType, data } = e as InputEvent
    if (inputType === 'insertText' && data && !down) input(data)
  })
  textarea.addEventListener('keydown', e => {
    down = true
    const { keyCode, key, isComposing } = e as KeyboardEvent
    if (isComposing) return
    if (keyCode !== 229) return input(key)
    const before = textarea.value
    setTimeout(() => {
      const now = textarea.value
      if (now.length > before.length) input(now.replace(before, ''))
      else if (now.length < before.length) input('\x7f')
    }, 0)
  })
  const onData = (hear: (data: string) => void) => {
    heard.add(hear)
    return { dispose: () => heard.delete(hear) }
  }
  const stop = sendLateInput({ textarea, input, onData } as unknown as Parameters<typeof sendLateInput>[0])
  const fire = (type: string, fields: object) =>
    textarea.dispatchEvent(Object.assign(new Event(type), { isComposing: false, ...fields }))
  return {
    out,
    heard,
    stop,
    key: (keyCode = 229, key = '', isComposing = false) => fire('keydown', { keyCode, key, isComposing }),
    up: () => fire('keyup', {}),
    type: (data: string, inputType = 'insertText', isComposing = false) => {
      textarea.value += data
      fire('input', { data, inputType, isComposing })
    },
    erase: () => {
      textarea.value = textarea.value.slice(0, -1)
      fire('input', { data: null, inputType: 'deleteContentBackward' })
    },
    wait: () => vi.advanceTimersByTime(5),
  }
}

test('a word that comes after xterm looked is sent, once, the same word again too', () => {
  const term = fakeTerm()
  for (const word of ['美女', '姐姐', '姐姐']) {
    term.key()
    term.wait()
    term.type(word)
    term.wait()
  }
  expect(term.out).toEqual(['美女', '姐姐', '姐姐'])
})

test('a word in time is left to xterm', () => {
  const term = fakeTerm()
  for (const word of ['你', '好']) {
    term.key()
    term.type(word)
    term.wait()
  }
  expect(term.out).toEqual(['你', '好'])
})

test('a word that comes after the key is up is left to xterm', () => {
  const term = fakeTerm()
  term.key()
  term.wait()
  term.up()
  term.type('美女')
  expect(term.out).toEqual(['美女'])
})

test('what is being composed is left to xterm', () => {
  const term = fakeTerm()
  term.key()
  term.wait()
  term.type('h', 'insertCompositionText', true)
  term.key(229, 'a', true)
  term.wait()
  term.type('a', 'insertText', true)
  term.type('哈', 'insertFromComposition')
  expect(term.out).toEqual([])
})

test('Backspace and Enter go as before', () => {
  const term = fakeTerm()
  term.key()
  term.type('你')
  term.wait()
  term.key()
  term.erase()
  term.wait()
  term.key(13, '\r')
  term.wait()
  expect(term.out).toEqual(['你', '\x7f', '\r'])
})

test('once stopped, it hears and sends nothing', () => {
  const term = fakeTerm()
  term.stop()
  term.key()
  term.wait()
  term.type('你')
  expect(term.out).toEqual([])
  expect(term.heard.size).toBe(0)
})
