// A file outside the project it was opened from, read on a phone at its whole path.

import { useMemo } from 'react'
import { useParams } from 'react-router'
import { useI18n } from '../../../core/i18n'
import { useSpaceView } from '../../../core/space'
import { useRootOf } from '../../../core/worktrees'
import { filesNote } from '../../../features/files/notes'
import { outsidePath } from '../../../model/files/paths'
import { outsideRoot } from '../../../model/files/worktrees'
import { machineOf } from '../../../model/space'
import { BackButton, PhoneBar } from '../bar'
import { FileReader } from './reader'

export function PhoneOutside() {
  const t = useI18n()
  const { key = '', '*': rest = '' } = useParams()
  const { machines } = useSpaceView()
  const { project, settled } = useRootOf(key)
  const { root, rel } = useMemo(() => outsideRoot(outsidePath(rest)), [rest])
  const note = filesNote(t, { project, root, settled, machine: project && machineOf(machines, project.mid) })
  if (note || !project)
    return (
      <>
        <PhoneBar>
          <BackButton />
        </PhoneBar>
        <p className="m-0 p-4 text-muted">{note}</p>
      </>
    )
  return <FileReader key={rest} project={project} root={root} rel={rel} outside />
}
