// What the tab of a file outside the project shows: the file read, at the lines it was opened at, its
// links leading to the files beside it.

import { useCallback, useMemo } from 'react'
import type { Params } from 'react-router'
import { useI18n } from '../../core/i18n'
import { useSpaceView } from '../../core/space'
import { useTabQuery } from '../../core/tabs'
import { useRootOf } from '../../core/worktrees'
import { ScrollScope } from '../../features/files/file-page'
import { filesNote } from '../../features/files/notes'
import { Preview } from '../../features/files/preview'
import { linesFrom } from '../../model/files/lines'
import { join, outsidePath } from '../../model/files/paths'
import { outsideRoot } from '../../model/files/worktrees'
import { machineOf } from '../../model/space'
import { outsideHref } from '../../utils/hrefs'

/** `params`: the key of the project it was opened from and its path, from the tab's id. */
export function OutsideTabPane({ id, params: { key = '', '*': rest = '' } }: { id: string; params: Params }) {
  const t = useI18n()
  const { project, settled } = useRootOf(key)
  const { machines } = useSpaceView()
  const { root, rel } = useMemo(() => outsideRoot(outsidePath(rest)), [rest])
  const hrefOf = useCallback((to: string) => outsideHref(key, join(root.path, to)), [key, root])
  const lines = linesFrom(new URLSearchParams(useTabQuery(id)).get('line'))
  const note = filesNote(t, { project, root, settled, machine: project && machineOf(machines, project.mid) })
  if (note || !project) return <p className="m-6 text-muted">{note}</p>
  return (
    <ScrollScope value={`tab:${id}`}>
      <div className="flex h-full">
        <Preview mid={project.mid} root={root} rel={rel} hrefOf={hrefOf} lines={lines} dirs outside />
      </div>
    </ScrollScope>
  )
}
