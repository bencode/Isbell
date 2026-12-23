import { afterEach, expect, test, vi } from 'vitest'
import type { Space, Via } from './space'
import { CallError, type Stream, type StreamEvents } from './streams'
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
  const space = {
    openStream: async () => ({ result, stream, via }),
    onDirect: () => () => {},
    directStatus: () => ({ state: 'none' }),
  } as unknown as Space
  const terminal = await openTerminal(
    space,
    'm',
    'w1:p1',
    { cols: 80, rows: 24 },
    { output: () => {}, size: () => {}, end: () => {}, via: () => {} },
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

type Side = { events: StreamEvents; said: string[]; size: unknown }

/** A terminal opened over the relay on a machine whose direct link opens when told, with what each
 * way was sent and what the screen was told. */
async function movable(state = 'opening') {
  vi.useFakeTimers()
  const ways: Partial<Record<'auto' | 'direct', Side>> = {}
  let answer: { open: () => void; fail: () => void } | undefined
  let heard: (() => void) | undefined
  const seen: string[] = []
  const openStream = (
    _mid: string,
    _m: string,
    p: object,
    _ms: number,
    events: StreamEvents,
    way = 'auto',
  ) => {
    const side: Side = { events, said: [], size: p }
    ways[way as 'auto' | 'direct'] = side
    const stream: Stream = {
      send: (k, size, body) =>
        side.said.push(
          [k, size && `${size.cols}x${size.rows}`, body && fromUtf8.decode(body)].filter(Boolean).join(' '),
        ),
      grant: () => side.said.push('grant'),
      consumed: () => {},
      close: () => side.said.push('close'),
      finish: () => {},
    }
    const opened = { result: { pointer: true }, stream, via: way === 'direct' ? 'lan' : 'relay' }
    if (way === 'auto') return Promise.resolve(opened)
    return new Promise((resolve, reject) => {
      answer = { open: () => resolve(opened), fail: () => reject(new CallError('timeout', 'no answer')) }
    })
  }
  let relayAnswers = () => {}
  let relayFails = () => {}
  let relayHeld = false
  const asked: unknown[] = []
  const space = {
    openStream,
    // Over the direct link, an answer would say nothing of what the relay still carries.
    call: () => Promise.reject(new Error('not over the relay')),
    relayCall: (_mid: string, _m: string, p: unknown) => {
      asked.push(p)
      if (!relayHeld) return Promise.resolve({})
      return new Promise((resolve, reject) => {
        relayAnswers = () => resolve({})
        relayFails = () => reject(new CallError('timeout', 'no answer'))
      })
    },
    onDirect: (_mid: string, h: () => void) => {
      heard = h
      return () => {
        heard = undefined
      }
    },
    directStatus: () => ({ state }),
  } as unknown as Space
  const terminal = await openTerminal(
    space,
    'm',
    'w1:p1',
    { cols: 80, rows: 24 },
    {
      output: bytes => seen.push(fromUtf8.decode(bytes)),
      size: () => {},
      end: error => seen.push(`end ${error?.code ?? 'taken'}`),
      via: via => seen.push(`via ${via}`),
    },
  )
  const settle = () => vi.advanceTimersByTimeAsync(0)
  return {
    terminal,
    seen,
    ways,
    linkOpens: () => {
      heard?.()
      return settle()
    },
    asked,
    /** The relay is slow: what it is asked waits, until told. */
    relaySlows: () => {
      relayHeld = true
    },
    relay: (how: 'answers' | 'fails') => {
      ;(how === 'answers' ? relayAnswers : relayFails)()
      return settle()
    },
    listening: () => heard !== undefined,
    answers: async (how: 'open' | 'fail') => {
      answer?.[how]()
      await settle()
    },
    type: (keys: string) => terminal.input(utf8.encode(keys)),
    screen: (way: 'auto' | 'direct', text: string) =>
      ways[way]?.events.data({ full: true, body: utf8.encode(text) }),
  }
}

test('once the direct link opens it moves there, and what the relay still says is not heard', async () => {
  const t = await movable()
  t.screen('auto', 'old')
  await t.linkOpens()
  // The machine lets the relay's stream go as the new one takes the pane, and may say so first.
  t.ways.auto?.events.end()
  await t.answers('open')
  t.screen('auto', 'late')
  t.screen('direct', 'new')
  expect(t.seen).toEqual(['old', 'via lan', 'new'])
  expect([t.ways.auto?.said, t.ways.direct?.said]).toEqual([['grant', 'close'], ['grant']])
  expect(t.listening()).toBe(false)

  t.type('a')
  expect(t.ways.direct?.said).toEqual(['grant', 'input a'])
  t.terminal.close()
  expect(t.ways.direct?.said.at(-1)).toBe('close')
})

test('it waits for a second without typing before it moves', async () => {
  const t = await movable()
  t.type('a')
  await t.linkOpens()
  await vi.advanceTimersByTimeAsync(900)
  t.type('b')
  await vi.advanceTimersByTimeAsync(900)
  expect(t.ways.direct).toBeUndefined()
  await vi.advanceTimersByTimeAsync(100)
  expect(t.ways.direct).toBeDefined()
  expect(t.ways.auto?.said).toEqual(['grant', 'input a', 'input b'])
  t.terminal.close()
})

test('what is typed and the size it takes while it moves go to the new stream, in order', async () => {
  const t = await movable()
  await t.linkOpens()
  t.type('ab')
  t.terminal.pointer?.(down)
  t.terminal.resize(100, 30)
  t.type('c')
  await vi.advanceTimersByTimeAsync(30)
  expect(t.ways.auto?.said).toEqual(['grant'])
  await t.answers('open')
  expect(t.ways.direct?.said).toEqual(['grant', 'resize 100x30', 'input ab', sent(down), 'input c'])
  t.terminal.close()
})

test('a move that fails leaves it on the relay, to try again when a link next opens', async () => {
  const t = await movable()
  await t.linkOpens()
  t.type('a')
  t.terminal.resize(100, 30)
  await vi.advanceTimersByTimeAsync(30)
  await t.answers('fail')
  expect(t.ways.auto?.said).toEqual(['grant', 'resize 100x30', 'input a'])
  expect(t.seen).toEqual([])

  await vi.advanceTimersByTimeAsync(1_000)
  await t.linkOpens()
  await t.answers('open')
  expect(t.seen).toEqual(['via lan'])
  t.terminal.close()
})

test('typing and turning the wheel all through a move that fails goes to the relay in a few frames', async () => {
  const t = await movable()
  await t.linkOpens()
  for (let i = 0; i < 80; i++) {
    t.terminal.pointer?.(scroll('up', 1))
    await vi.advanceTimersByTimeAsync(30)
  }
  t.terminal.pointer?.(scroll('down', 1))
  for (let i = 0; i < 80; i++) {
    t.type('a')
    await vi.advanceTimersByTimeAsync(30)
  }
  await t.answers('fail')
  expect(t.ways.auto?.said).toEqual([
    'grant',
    sent(scroll('up', 80)),
    sent(scroll('down', 1)),
    `input ${'a'.repeat(80)}`,
  ])
  t.terminal.close()
})

test('a link that opened while the relay stream did is moved to at once', async () => {
  const t = await movable('open')
  await vi.advanceTimersByTimeAsync(0)
  await t.answers('open')
  expect(t.seen).toEqual(['via lan'])
  t.terminal.close()
})

test('a move that fails after the relay stream ended says how that one ended', async () => {
  const t = await movable()
  await t.linkOpens()
  t.ways.auto?.events.end({ code: 'disconnected', msg: 'lost' })
  expect(t.seen).toEqual([])
  await t.answers('fail')
  expect(t.seen).toEqual(['end disconnected'])
  expect(t.listening()).toBe(false)
})

test('one taken by another screen does not move', async () => {
  const t = await movable()
  t.ways.auto?.events.end()
  await t.linkOpens()
  expect(t.seen).toEqual(['end taken'])
  expect(t.ways.direct).toBeUndefined()
})

test('closed while it moves, it sends what was typed and lets go of both streams', async () => {
  const t = await movable()
  await t.linkOpens()
  t.type('a')
  t.terminal.close()
  await t.answers('open')
  expect(t.ways.auto?.said).toEqual(['grant', 'close'])
  expect(t.ways.direct?.said).toEqual(['grant', 'input a', 'close'])
  expect(t.seen).toEqual([])
})

test('it moves only once the relay has carried what was typed, however long that takes', async () => {
  const t = await movable()
  t.relaySlows()
  t.type('abc')
  await t.linkOpens()
  await vi.advanceTimersByTimeAsync(5_000)
  expect(t.ways.auto?.said).toEqual(['grant', 'input abc'])
  expect(t.asked).toEqual([
    { method: 'pane.read', params: { pane_id: 'w1:p1', source: 'visible', lines: 1 } },
  ])
  expect(t.ways.direct).toBeUndefined()

  await t.relay('answers')
  expect(t.ways.direct).toBeDefined()
  await t.answers('open')
  expect(t.seen).toEqual(['via lan'])
  t.terminal.close()
})

test('what is typed while the relay is asked goes over it at once, and is waited for too', async () => {
  const t = await movable()
  t.relaySlows()
  await t.linkOpens()
  t.type('a')
  await vi.advanceTimersByTimeAsync(30)
  expect(t.ways.auto?.said).toEqual(['grant', 'input a'])
  await t.relay('answers')
  expect(t.ways.direct).toBeUndefined()

  await vi.advanceTimersByTimeAsync(1_000)
  expect(t.asked).toHaveLength(2)
  expect(t.ways.direct).toBeUndefined()
  await t.relay('answers')
  expect(t.ways.direct).toBeDefined()
  t.terminal.close()
})

test('a link that opens again while the relay is asked moves the terminal once', async () => {
  const t = await movable()
  t.relaySlows()
  await t.linkOpens()
  await t.linkOpens()
  expect(t.asked).toHaveLength(1)
  await t.relay('answers')
  expect(t.ways.direct).toBeDefined()
  t.terminal.close()
})

test('a relay that does not answer keeps the terminal, to try again when a link next opens', async () => {
  const t = await movable()
  t.relaySlows()
  await t.linkOpens()
  await t.relay('fails')
  expect(t.ways.direct).toBeUndefined()
  expect(t.seen).toEqual([])

  await t.linkOpens()
  await t.relay('answers')
  expect(t.ways.direct).toBeDefined()
  t.terminal.close()
})

test('closed or ended while the relay is asked, it does not move', async () => {
  for (const how of ['closed', 'ended']) {
    const t = await movable()
    t.relaySlows()
    await t.linkOpens()
    if (how === 'closed') t.terminal.close()
    else t.ways.auto?.events.end()
    await t.relay('answers')
    expect(t.ways.direct).toBeUndefined()
  }
})
