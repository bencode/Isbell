// The files a document shows beside itself, read from its machine: a Markdown document's images, an
// HTML page's every file. Each is read once, and only a few at a time, since the gateway allows a
// connection 8 streams and terminals and chats need theirs.

import { CallError } from '../streams'
import { mediaType } from './content'
import type { FileRead } from './remote'

/** At most this many of a document's files are read at once. */
const AT_ONCE = 3

/** Runs what it is given at most `n` at a time, the rest in the order they came. */
export function limiter(n: number): <T>(run: () => Promise<T>) => Promise<T> {
  const waiting: (() => void)[] = []
  let running = 0

  // A slot freed goes straight to the next run waiting, so none can slip in between.
  const acquire = () => {
    if (running < n) {
      running += 1
      return Promise.resolve()
    }
    return new Promise<void>(resolve => {
      waiting.push(resolve)
    })
  }
  const release = () => {
    const next = waiting.shift()
    if (next) next()
    else running -= 1
  }

  return async run => {
    await acquire()
    try {
      return await run()
    } finally {
      release()
    }
  }
}

/** `read`, for the file at `rel` alone: a page's scripts can ask for any file under its root, which for
 * one outside a project may be a whole home, keys and all. */
export const onlyOf =
  <A extends unknown[], T>(rel: string, read: (rel: string, ...rest: A) => Promise<T>) =>
  (asked: string, ...rest: A): Promise<T> =>
    asked === rel
      ? read(asked, ...rest)
      : Promise.reject(new CallError('not_found', `${asked} is not read for a page outside a project`))

/** Reads the files of one document by their paths under the root: each path once, AT_ONCE at a
 * time, typed by name. A file larger than `readFile`'s limit rejects as `too_large`. */
export function assetReader(readFile: (rel: string) => Promise<FileRead>): (rel: string) => Promise<Blob> {
  const reads = new Map<string, Promise<Blob>>()
  const gate = limiter(AT_ONCE)

  const readOne = (rel: string) =>
    gate(async () => {
      const { bytes } = await readFile(rel)
      if (!bytes) throw new CallError('too_large', `${rel} is larger than the preview limit`)
      const type = mediaType(rel)
      return new Blob([bytes], type ? { type } : {})
    })

  return rel => {
    const known = reads.get(rel)
    if (known) return known
    const blob = readOne(rel)
    reads.set(rel, blob)
    return blob
  }
}
