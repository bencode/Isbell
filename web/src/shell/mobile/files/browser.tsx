// A project's files on a phone, the same from a session and in the Files tab: the project and the
// worktree picked above their tree, or why they cannot be read. What is looked at is kept, for the
// tab to show it, and the project to come back to it.

import { useEffect } from 'react'
import { useI18n } from '../../../core/i18n'
import { browseFiles, filesRootOf } from '../../../core/prefs'
import { useSpaceView } from '../../../core/space'
import { useRootOf } from '../../../core/worktrees'
import { filesNote } from '../../../features/files/notes'
import { machineOf } from '../../../model/space'
import { ProjectSheet } from '../project-sheet'
import { FilesBar, FilesTree } from './tree'

type Props = {
  /** The project and worktree to show, by its root's key. */
  rootKey: string
  /** A directory to open down to, relative to the root ('' for none). */
  dir?: string
  /** Another project or worktree is picked. */
  onRoot: (rootKey: string) => void
  asTab?: boolean
}

export function FilesBrowser({ rootKey, dir = '', onRoot, asTab = false }: Props) {
  const t = useI18n()
  const { machines } = useSpaceView()
  const { project, roots, root: asked, settled } = useRootOf(rootKey)
  // A worktree gone gives way to the project's own directory.
  const root = asked ?? (settled ? roots[0] : undefined)
  const shown = root && project?.key
  // As asked: one missing only because its machine did not answer is come back to.
  useEffect(() => {
    if (shown) browseFiles(shown, rootKey)
  }, [shown, rootKey])

  const note = filesNote(t, { project, root, settled, machine: project && machineOf(machines, project.mid) })
  const picker = <ProjectSheet current={project} onPick={p => onRoot(filesRootOf(p.key))} />
  if (note || !project || !root)
    return (
      <>
        <FilesBar asTab={asTab}>{picker}</FilesBar>
        <p className="m-0 p-4 text-muted">{note}</p>
      </>
    )
  return (
    <FilesTree
      key={root.key}
      project={project}
      roots={roots}
      root={root}
      dir={dir}
      picker={picker}
      onRoot={at => onRoot(at.key)}
      asTab={asTab}
    />
  )
}
