// A phone's Files tab: the files of the project looked at last, wherever that was, or at first of the
// one last active. A file read opens over the tab, at its address, as from anywhere else.

import { useI18n } from '../../../core/i18n'
import { browseFiles, filesRootOf, useLocal } from '../../../core/prefs'
import { useProjects, useSpaceView } from '../../../core/space'
import { parseRootKey } from '../../../model/files/worktrees'
import { browsable, latestOnline } from '../../../model/projects'
import { projectsSettled } from '../../../model/space'
import { TabBar } from '../tab-bar'
import { FilesBrowser } from './browser'
import { FilesBar } from './tree'

export function PhoneFilesTab() {
  const t = useI18n()
  const settled = projectsSettled(useSpaceView())
  const { filesTab } = useLocal().layout
  const projects = useProjects().filter(p => p.path)
  const project =
    projects.find(p => p.key === filesTab) ?? (settled ? latestOnline(browsable(projects)) : undefined)
  return (
    <>
      {project ? (
        <FilesBrowser
          rootKey={filesRootOf(project.key)}
          onRoot={key => browseFiles(parseRootKey(key).project, key)}
          asTab
        />
      ) : (
        <>
          <FilesBar asTab />
          <p className="m-0 p-4 text-muted">{t(settled ? 'mobile.noProject' : 'board.loading')}</p>
        </>
      )}
      <TabBar />
    </>
  )
}
