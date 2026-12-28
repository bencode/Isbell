// A project's files on a phone, at the addresses they have everywhere: its tree, or a file read over
// the tree, which stays behind it as it was left.

import { Activity } from 'react'
import { useNavigate, useParams } from 'react-router'
import { useI18n } from '../../../core/i18n'
import { useSpaceView } from '../../../core/space'
import { useRootOf } from '../../../core/worktrees'
import { filesNote } from '../../../features/files/notes'
import { machineOf } from '../../../model/space'
import { projectFilesHref } from '../../../utils/hrefs'
import { BackButton, PhoneBar } from '../bar'
import { FilesBrowser } from './browser'
import { FileReader } from './reader'

export function PhoneFiles() {
  const { key = '', '*': rest = '' } = useParams()
  const navigate = useNavigate()
  // An address ending in '/' names a directory.
  const reading = rest.endsWith('/') ? '' : rest
  return (
    <>
      <Activity mode={reading ? 'hidden' : 'visible'}>
        <FilesBrowser
          rootKey={key}
          dir={reading ? '' : rest.slice(0, -1)}
          // In place, so that back still leaves the files.
          onRoot={to => navigate(projectFilesHref(to), { replace: true })}
        />
      </Activity>
      {reading ? <Reading rootKey={key} rel={reading} /> : null}
    </>
  )
}

function Reading({ rootKey, rel }: { rootKey: string; rel: string }) {
  const t = useI18n()
  const { machines } = useSpaceView()
  const { project, root, settled } = useRootOf(rootKey)
  const note = filesNote(t, { project, root, settled, machine: project && machineOf(machines, project.mid) })
  if (note || !project || !root)
    return (
      <>
        <PhoneBar>
          <BackButton />
        </PhoneBar>
        <p className="m-0 p-4 text-muted">{note}</p>
      </>
    )
  return <FileReader key={`${root.key}:${rel}`} project={project} root={root} rel={rel} />
}
