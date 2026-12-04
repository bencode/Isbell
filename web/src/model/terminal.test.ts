import { afterEach, expect, test, vi } from 'vitest'
import type { Space, Via } from './space'
import type { Stream } from './streams'
import { openTerminal } from './terminal'

const utf8 = new TextEncoder()
const fromUtf8 = new TextDecoder()

/** A terminal on a space that opens every stream over `via`, from a gateway that answers `result`,
 * with the input frames it sent, and its pointer frames as `pointer <json>`. */
async function terminalOver(via: Via, result: unknown = { pointer: true }) {
  const inputs: string[] = []
  const stream: Stream = {
    send: (k, _size, body) => {
      if (k === 'input') inputs.push(fromUtf8.decode(body))
      if (k === 'pointer') inputs.push(`pointer ${fromUtf8.decode(body)}`)
    },
    grant: () => {},
    consumed: () => {},
    close: () => {},
    finish: () => {},
  }
  const space = { openStream: async () => ({ result, stream, via }) } as unknown as Space
  const terminal = await openTerminal(
    space,
    'm',
    'w1:p1',
    { cols: 80, rows: 24 },
    { output: () => {}, size: () => {}, end: () => {} },
  )
  return { terminal, inputs, type: (keys: string) => [...keys].map(k => terminal.input(utf8.encode(k))) }
}

afterEach(() => vi.useRealTimers())

test('on the relay, keys typed within 30ms go out as one frame, and closing sends what is left', async () => {
  vi.useFakeTimers()
  const { terminal, inputs, type } = await terminalOver('relay')

  type('abc')
  expect(inputs).toEqual([])
  vi.advanceTimersByTime(30)
  expect(inputs).toEqual(['abc'])

  type('d')
  terminal.close()
  expect(inputs).toEqual(['abc', 'd'])
})

test('on a direct link, each key goes out at once', async () => {
  const { terminal, inputs, type } = await terminalOver('lan')
  type('ab')
  expect(inputs).toEqual(['a', 'b'])
  terminal.close()
})

const at = { column: 3, row: 4, modifiers: 0 }
const down = { type: 'mouse', action: 'down', ...at } as const
const scroll = (direction: 'up' | 'down', lines: number) =>
  ({ type: 'scroll', direction, lines, ...at }) as const
const sent = (p: object) => `pointer ${JSON.stringify(p)}`

test('a gateway that does not say it takes clicks and the wheel is sent none', async () => {
  expect((await terminalOver('relay', {})).terminal.pointer).toBeUndefined()
  expect((await terminalOver('relay', null)).terminal.pointer).toBeUndefined()
})

test('on the relay, the wheel turned one way within 30ms goes out as one frame, and a click at once', async () => {
  vi.useFakeTimers()
  const { terminal, inputs } = await terminalOver('relay')

  terminal.pointer?.(scroll('up', 1))
  terminal.pointer?.(scroll('up', 2))
  expect(inputs).toEqual([])
  terminal.pointer?.(scroll('down', 1))
  expect(inputs).toEqual([sent(scroll('up', 3))])
  vi.advanceTimersByTime(30)
  expect(inputs).toEqual([sent(scroll('up', 3)), sent(scroll('down', 1))])

  terminal.pointer?.(down)
  expect(inputs.at(-1)).toBe(sent(down))
  terminal.close()
})

test('keys, clicks and the wheel go out in the order they came', async () => {
  vi.useFakeTimers()
  const { terminal, inputs, type } = await terminalOver('relay')

  type('ab')
  terminal.pointer?.(scroll('up', 1))
  type('c')
  terminal.pointer?.(down)
  expect(inputs).toEqual(['ab', sent(scroll('up', 1)), 'c', sent(down)])
  vi.advanceTimersByTime(30)
  expect(inputs).toHaveLength(4)
  terminal.close()
})

test('on a direct link, the wheel goes out at once', async () => {
  const { terminal, inputs } = await terminalOver('lan')
  terminal.pointer?.(scroll('up', 1))
  terminal.pointer?.(scroll('up', 1))
  expect(inputs).toEqual([sent(scroll('up', 1)), sent(scroll('up', 1))])
  terminal.close()
})
