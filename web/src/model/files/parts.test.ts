import { expect, test } from 'vitest'
import { PART_MAX, partReader } from './parts'
import type { FileRead, Range } from './remote'

const SIZE = 10 << 20

/** A gateway reading a file of SIZE bytes, each byte its offset's low 8 bits; one too old for
 * ranges reads from the start and says nowhere it starts. */
const gateway = (old = false) => {
  const asked: Range[] = []
  const readFile = async (_rel: string, range: Range): Promise<FileRead> => {
    asked.push(range)
    const start = old ? 0 : range.tail === undefined ? Math.min(range.offset ?? 0, SIZE) : SIZE - range.tail
    const length = Math.min(range.want ?? SIZE, SIZE - start)
    const bytes = Uint8Array.from({ length }, (_, i) => (start + i) & 0xff)
    return old ? { size: SIZE, bytes } : { size: SIZE, offset: start, bytes }
  }
  return { asked, readFile }
}

test('a part is read as asked, and no more than PART_MAX of it', async () => {
  const { asked, readFile } = gateway()
  const part = partReader(readFile)

  const probe = await part('v.mp4', { start: 0, end: 1 })
  const rest = await part('v.mp4', { start: 300 })
  const last = await part('v.mp4', { suffix: 4 })

  expect([probe.start, probe.bytes.length, probe.total]).toEqual([0, 2, SIZE])
  expect([rest.start, rest.bytes.length, rest.bytes[0]]).toEqual([300, PART_MAX, 300 & 0xff])
  expect([last.start, last.bytes.length]).toEqual([SIZE - 4, 4])
  expect(asked).toEqual([
    { offset: 0, want: 2 },
    { offset: 300, want: PART_MAX },
    { tail: 4, want: 4 },
  ])
})

test('a part past the end is refused, and so is any but the first on an old gateway', async () => {
  const outcome = (read: Promise<unknown>) =>
    read.then(
      () => 'read',
      (err: { code: string }) => err.code,
    )
  const part = partReader(gateway().readFile)
  const old = partReader(gateway(true).readFile)

  expect(await outcome(part('v.mp4', { start: SIZE }))).toBe('out_of_range')
  expect(await outcome(old('v.mp4', { start: 0, end: 1 }))).toBe('read')
  expect(await outcome(old('v.mp4', { start: 300 }))).toBe('no_ranges')
  expect(await outcome(old('v.mp4', { suffix: 4 }))).toBe('no_ranges')
})
