// A video or a song, played by the browser's own player on the preview origin, which reads it part by
// part as it plays and as it is sought in; or, when it cannot be, what the caller shows instead.

import { type ReactNode, useCallback, useMemo, useRef, useState } from 'react'
import type { MediaKind } from '../../../model/files/content'
import type { PartReader } from '../../../model/files/parts'
import { CallError } from '../../../model/streams'
import { PreviewFrame } from '../html'

/** Why it is not played: the browser cannot play it; its machine cannot read part of a file; or
 * reading it failed, which failed the player. */
export type Unplayed = 'unplayable' | 'old' | { error: unknown }

type Props = {
  /** The file, relative to the root `read` and `readPart` read under. */
  entry: string
  title: string
  kind: MediaKind
  read: (rel: string) => Promise<Blob>
  readPart: PartReader
  fallback: (why: Unplayed) => ReactNode
}

export function MediaRenderer({ entry, title, kind, read, readPart, fallback }: Props) {
  const [failed, setFailed] = useState<Unplayed>()
  // The first reason holds: a machine too old fails the player too.
  const fail = useCallback((why: Unplayed) => setFailed(was => was ?? why), [])
  // The last read that failed, for the player failing after it; asks past the end are the player's
  // own probing, and fail nothing.
  const readFailed = useRef<unknown>(undefined)
  const watched = useMemo<PartReader>(
    () => (rel, range) =>
      readPart(rel, range).catch((err: unknown) => {
        if (err instanceof CallError && err.code === 'no_ranges') fail('old')
        else if (!(err instanceof CallError && err.code === 'out_of_range')) readFailed.current = err
        throw err
      }),
    [readPart, fail],
  )
  const unplayable = useCallback(
    () => fail(readFailed.current === undefined ? 'unplayable' : { error: readFailed.current }),
    [fail],
  )
  if (failed) return fallback(failed)
  return (
    <PreviewFrame
      entry={entry}
      title={title}
      read={read}
      readPart={watched}
      as={kind}
      onUnplayable={unplayable}
    />
  )
}
