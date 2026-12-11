// A machine's archives, read when the archived list is shown: the files of `~/.isbell/archive/`
// listed, then the newest hundred read, four at a time. One that cannot be read or is no archive is
// left out and named, not let stop the rest. Read again only when asked.

import { useCallback, useEffect, useState } from 'react'
import { type Archive, archiveDir, archiveNames, archivePath, parseArchive } from '../model/archive'
import { isMissing, list, read } from '../model/files/remote'
import { useSpace } from './space'

const MOST = 100
const AT_ONCE = 4
/** Far above what one archiving takes. */
const ARCHIVE_MAX = 1 << 20

export type Archives =
  | { status: 'loading' }
  | { status: 'ready'; files: Archive[]; skipped: string[] }
  | { status: 'error'; error: unknown }

/** The archives on machine `mid`, read on first use, when `mid` changes, and on `reload()`. */
export function useArchives(mid: string | undefined): { archives: Archives; reload: () => void } {
  const space = useSpace()
  // Read for which machine: another's, or none's, is not shown while the new read runs.
  const [found, setFound] = useState<{ mid: string; archives: Archives }>()
  const [round, setRound] = useState(0)
  const reload = useCallback(() => setRound(n => n + 1), [])

  useEffect(() => {
    // Read again on each round asked for.
    void round
    if (!mid) return
    let live = true
    setFound({ mid, archives: { status: 'loading' } })
    const run = async () => {
      let names: string[]
      try {
        names = archiveNames((await list(space.call, mid, archiveDir)).entries).slice(0, MOST)
      } catch (err) {
        if (isMissing(err)) return { status: 'ready' as const, files: [], skipped: [] }
        throw err
      }
      const found: (Archive | undefined)[] = new Array(names.length)
      let next = 0
      const worker = async () => {
        while (next < names.length) {
          const i = next++
          const name = names[i] as string
          try {
            const file = await read(space.openStream, mid, archivePath(name), ARCHIVE_MAX)
            found[i] = file.bytes ? parseArchive(name, new TextDecoder().decode(file.bytes)) : undefined
          } catch (err) {
            console.warn('could not read', archivePath(name), 'of', mid, err)
          }
        }
      }
      await Promise.all(Array.from({ length: AT_ONCE }, worker))
      return {
        status: 'ready' as const,
        // Archived the latest first, two of one day too.
        files: found.filter((a): a is Archive => !!a).sort((a, b) => b.archivedAt - a.archivedAt),
        skipped: names.filter((_, i) => !found[i]),
      }
    }
    run()
      .then(result => {
        if (live) setFound({ mid, archives: result })
      })
      .catch((err: unknown) => {
        if (live) setFound({ mid, archives: { status: 'error', error: err } })
      })
    return () => {
      live = false
    }
  }, [space, mid, round])

  const archives: Archives = found && found.mid === mid ? found.archives : { status: 'loading' }
  return { archives, reload }
}
