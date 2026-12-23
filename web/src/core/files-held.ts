// Which files a machine has, asked a directory at a time, for the paths an agent names that are links
// only where the file is there. Asked as such a path shows; what is known is told to every view.

import { useSyncExternalStore } from 'react'
import type { Place } from '../model/files/mentions'
import { isMissing, list } from '../model/files/remote'
import type { Caller } from '../model/herdr'
import { dirKey } from '../model/projects'

/** A directory asked for within this long is not asked for again. */
const ASK_AGAIN_MS = 10_000

/** `cut`: it has more than the listing gave, so a file not in `files` may still be there. */
type Held = { files: Set<string>; cut: boolean }

/** Both by `dirKey(mid, dir)`. */
const asked = new Map<string, { at: number; done: Promise<void> }>()
const held = new Map<string, Held>()
const listeners = new Set<() => void>()
let version = 0

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function settle(id: string, found: Held) {
  held.set(id, found)
  version += 1
  for (const listener of listeners) listener()
}

/** Asks machine `mid` which files `dir` has; done once it is known, or cannot be, which leaves what
 * was known, or counts as having none. */
export function askFiles(call: Caller, mid: string, dir: string): Promise<void> {
  const id = dirKey(mid, dir)
  const last = asked.get(id)
  if (last && Date.now() - last.at < ASK_AGAIN_MS) return last.done
  const done = list(call, mid, dir).then(
    ({ entries, truncated }) =>
      settle(id, {
        files: new Set(entries.filter(e => e.kind === 'file').map(e => e.name)),
        cut: truncated,
      }),
    (err: unknown) => {
      const missing = isMissing(err)
      if (!missing) console.error(`could not list ${dir}`, err)
      if (missing || !held.has(id)) settle(id, { files: new Set(), cut: false })
    },
  )
  asked.set(id, { at: Date.now(), done })
  return done
}

/** Whether machine `mid` has the file; undefined while that is not known. */
export function holds(mid: string, { dir, name }: Place): boolean | undefined {
  const found = held.get(dirKey(mid, dir))
  return found && (found.files.has(name) || found.cut)
}

/** Draws the view again as more is known. */
export const useFilesHeld = () => useSyncExternalStore(subscribe, () => version)
