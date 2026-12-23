import { expect, test, vi } from 'vitest'
import type { RpcError } from '../frame'
import type { Space } from '../space'
import type { Stream, StreamEvents } from '../streams'
import { read, upload } from './remote'

/** A space whose file stream answers `result` and then, once credit comes, sends `chunks`. */
function serving(result: unknown, chunks: number[][], end?: { code: string; msg: string }) {
  const seen = { granted: 0, consumed: 0, closed: false }
  let events: StreamEvents | undefined
  const stream: Stream = {
    send: () => {},
    grant: n => {
      seen.granted += n
      for (const chunk of chunks) events?.data({ full: false, body: Uint8Array.from(chunk) })
      if (!seen.closed) events?.end(end)
    },
    consumed: n => {
      seen.consumed += n
    },
    close: () => {
      seen.closed = true
    },
    finish: () => {},
  }
  const open = (async (_mid, _m, _p, _timeout, e) => {
    events = e
    return { result, stream, via: 'relay' }
  }) as Space['openStream']
  return { open, seen }
}

test('a file arrives whole, and what was read is counted as consumed', async () => {
  const { open, seen } = serving({ size: 5, mtime: 9 }, [
    [104, 105],
    [33, 33, 10],
  ])
  const got = await read(open, 'm', '/a.md', 100)
  expect(got).toEqual({ size: 5, mtime: 9, bytes: Uint8Array.from([104, 105, 33, 33, 10]) })
  expect(seen.consumed).toBe(5)
})

test('a file over the limit is closed unread, or as soon as it grows past it', async () => {
  const big = serving({ size: 200 }, [[1]])
  expect(await read(big.open, 'm', '/big.bin', 100)).toEqual({ size: 200 })
  expect(big.seen).toEqual({ granted: 0, consumed: 0, closed: true })

  const growing = serving({ size: 2 }, [
    [1, 2],
    [3, 4],
  ])
  expect(await read(growing.open, 'm', '/log', 3)).toEqual({ size: 4 })
  expect(growing.seen.closed).toBe(true)
})

test('a file found as a previous read had it is not sent again, and one changed since is', async () => {
  const previous = { size: 2, mtime: 9, offset: 0, bytes: Uint8Array.from([1, 2]) }
  const same = serving({ size: 2, mtime: 9, offset: 0 }, [[1, 2]])
  expect(await read(same.open, 'm', '/a.md', 100, {}, previous)).toBe(previous)
  expect(same.seen).toEqual({ granted: 0, consumed: 0, closed: true })

  const changed = serving({ size: 2, mtime: 10, offset: 0 }, [[3, 4]])
  const got = await read(changed.open, 'm', '/a.md', 100, {}, previous)
  expect(got).toEqual({ size: 2, mtime: 10, offset: 0, bytes: Uint8Array.from([3, 4]) })
})

test('a range starts where the gateway says, and stops at what is wanted', async () => {
  const from = serving({ size: 10, offset: 4 }, [
    [4, 5, 6],
    [7, 8, 9],
  ])
  expect(await read(from.open, 'm', '/log', 100, { offset: 4, want: 4 })).toEqual({
    size: 10,
    offset: 4,
    bytes: Uint8Array.from([4, 5, 6, 7]),
  })
  expect(from.seen).toMatchObject({ granted: 4, closed: true })
  // At the end there is nothing to read.
  const end = serving({ size: 10, offset: 10 }, [])
  expect(await read(end.open, 'm', '/log', 100, { offset: 10 })).toEqual({
    size: 10,
    offset: 10,
    bytes: new Uint8Array(0),
  })
  // A gateway too old for ranges reads from the start, and says nothing of where.
  const old = serving({ size: 3 }, [[1, 2, 3]])
  expect(await read(old.open, 'm', '/log', 100, { tail: 2 })).toEqual({
    size: 3,
    bytes: Uint8Array.from([1, 2, 3]),
  })
})

test('a range within one window is asked for once, so that nothing past it is sent', async () => {
  const { open, seen } = serving({ size: 3 << 20, offset: 0 }, [
    Array(600 << 10).fill(1),
    Array(424 << 10).fill(1),
  ])
  const got = await read(open, 'm', '/log', 1 << 20, { offset: 0, want: 1 << 20 })
  expect(got.bytes).toHaveLength(1 << 20)
  expect(seen).toEqual({ granted: 1 << 20, consumed: 0, closed: true })
})

test('a read the machine ends with an error fails with it', async () => {
  const { open } = serving({ size: 1 }, [], { code: 'io_error', msg: 'disk' })
  await expect(read(open, 'm', '/a.md', 100)).rejects.toMatchObject({ code: 'io_error' })
})

/** A space whose upload stream grants `credit` at once, ends with `end` once finished, and keeps the
 * size of each chunk sent. */
function taking(credit: number, end?: RpcError) {
  const sent: number[] = []
  let events: StreamEvents | undefined
  const stream: Stream = {
    send: (_k, _size, body) => sent.push(body?.length ?? 0),
    grant: () => {},
    consumed: () => {},
    close: () => {},
    finish: () => events?.end(end),
  }
  const open = (async (_mid, _m, _p, _timeout, e) => {
    events = e
    queueMicrotask(() => e.credit?.(credit))
    return { result: { path: '/t/1f/a.png' }, stream, via: 'relay' }
  }) as Space['openStream']
  return { open, sent, more: (n: number) => events?.credit?.(n) }
}

test('an upload sends chunks only as credit allows, and resolves to where the file landed', async () => {
  const { open, sent, more } = taking(70 << 10)
  const progress: number[] = []
  const done = upload(open, 'm', 'a.png', new Uint8Array(100 << 10), n => progress.push(n))
  await vi.waitFor(() => expect(sent).toEqual([63 << 10]))
  await new Promise(resolve => setTimeout(resolve, 100))
  expect(sent).toHaveLength(1)
  more(63 << 10)
  expect(await done).toBe('/t/1f/a.png')
  expect(sent).toEqual([63 << 10, 37 << 10])
  expect(progress).toEqual([63 << 10, 100 << 10])
})

test('an upload the machine ends with an error fails with it', async () => {
  const { open } = taking(1 << 20, { code: 'io_error', msg: 'disk full' })
  await expect(upload(open, 'm', 'a.png', new Uint8Array(10), () => {})).rejects.toMatchObject({
    code: 'io_error',
  })
})
