// A page under a project, such as a design draft, on its own in the window: opened in a tab of
// its own, it connects and reads its files itself, so the tab it came from may close.

import { useEffect, useMemo } from 'react'
import { useParams } from 'react-router'
import { HtmlRenderer } from '../../components/renderers/html'
import { useI18n } from '../../core/i18n'
import { useSpace, useSpaceView } from '../../core/space'
import { useRootOf } from '../../core/worktrees'
import { assetReader } from '../../model/files/assets'
import { PART_MAX, partReader } from '../../model/files/parts'
import { join, nameOf } from '../../model/files/paths'
import { PREVIEW_MAX, read } from '../../model/files/remote'
import { machineOf } from '../../model/space'
import { filesNote } from './notes'

export function PageView() {
  const t = useI18n()
  const params = useParams()
  const rel = params['*'] ?? ''
  const { openStream } = useSpace()
  const { machines } = useSpaceView()
  const { project, root: at, settled } = useRootOf(params.key ?? '')
  const mid = project?.mid ?? ''
  const root = at?.path
  const asset = useMemo(
    () => (root ? assetReader(under => read(openStream, mid, join(root, under), PREVIEW_MAX)) : undefined),
    [openStream, mid, root],
  )
  const part = useMemo(
    () =>
      root
        ? partReader((under, range) => read(openStream, mid, join(root, under), PART_MAX, range))
        : undefined,
    [openStream, mid, root],
  )

  useEffect(() => {
    document.title = nameOf(rel)
  }, [rel])

  const note = filesNote(t, {
    project,
    root: at,
    settled,
    machine: project && machineOf(machines, project.mid),
  })
  if (note || !asset) return <p className="m-6 text-muted">{note}</p>
  return (
    <div className="flex h-screen flex-col">
      <HtmlRenderer entry={rel} title={nameOf(rel)} read={asset} readPart={part} />
    </div>
  )
}
