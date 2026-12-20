// Parts of a file, read as a player asks for them with an HTTP Range: a video or a song plays, and
// is sought in, without the whole of it being read first.

import { CallError } from '../streams'
import { limiter } from './assets'
import type { FileRead, Range } from './remote'

/** At most this much is read for one ask; an ask for more, or for all the rest, gets this much, and
 * the player asks again from where it ends. */
export const PART_MAX = 2 << 20

/** At most this many parts are read at once, leaving the gateway's streams to terminals and chats. */
const AT_ONCE = 2

/** What a player asks for: from `start` to `end` inclusive, or to the end; or the last `suffix` bytes. */
export type ByteRange = { start: number; end?: number } | { suffix: number }

/** Bytes of the file from `start`, which has `total` bytes in all. */
export type Part = { bytes: Uint8Array<ArrayBuffer>; start: number; total: number }

export type PartReader = (rel: string, range: ByteRange) => Promise<Part>

/** What `range` asks the gateway to read, at most PART_MAX. */
const toRead = (range: ByteRange): Range =>
  'suffix' in range
    ? { tail: range.suffix, want: Math.min(range.suffix, PART_MAX) }
    : {
        offset: range.start,
        want: Math.min(PART_MAX, range.end === undefined ? PART_MAX : range.end - range.start + 1),
      }

/**
 * Reads parts of the files under a root, AT_ONCE at a time. Rejects as `no_ranges` when the gateway
 * is too old to read from anywhere but the start, and as `out_of_range` for an ask past the end.
 */
export function partReader(readFile: (rel: string, range: Range) => Promise<FileRead>): PartReader {
  const gate = limiter(AT_ONCE)
  return (rel, range) =>
    gate(async () => {
      const asked = toRead(range)
      const file = await readFile(rel, asked)
      // An old gateway says nowhere it starts, as it always starts at 0.
      if (file.offset === undefined && (asked.offset || asked.tail)) {
        throw new CallError('no_ranges', 'the machine is too old to read part of a file')
      }
      const bytes = file.bytes ?? new Uint8Array(0)
      if (bytes.length === 0) throw new CallError('out_of_range', `${rel} has no bytes there`)
      return { bytes, start: file.offset ?? 0, total: file.size }
    })
}
