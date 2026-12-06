// The second column: a project's sessions or its files, as the address says, and starting another
// session. Going between them leaves the tab shown as it is.

import { lazy, Suspense, useEffect, useRef } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { useI18n } from '../../core/i18n'
import { useLocal } from '../../core/prefs'
import { useProjects } from '../../core/space'
import { useTabActions } from '../../core/tabs'
import { useFilesRoots } from '../../core/worktrees'
import { NewSessionMenu } from '../../features/session/new-session-menu'
import { dirOf } from '../../model/files/paths'
import { parseRootKey } from '../../model/files/worktrees'
import { sessionTabId, withTerminal } from '../../model/tabs'
import { projectFilesHref, projectHref, projectSkillsHref } from '../../utils/hrefs'
import { filesOf, rootKeyOf, skillsOf } from './address'
import { BAR } from './bar'
import { SessionsPanel } from './sessions-panel'

// The tree reads with the same code as a project's files, and loads it when first shown.
const FilesPanel = lazy(() => import('./files-panel').then(m => ({ default: m.FilesPanel })))
const SkillsPanel = lazy(() => import('./skills-panel').then(m => ({ default: m.SkillsPanel })))

const TAB =
  'relative flex h-full items-center text-[13px] no-underline transition-colors duration-75 hover:text-text focus-visible:outline-2 focus-visible:outline-accent'
const SHOWN =
  "font-semibold text-text after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-text after:content-['']"

/** Where the project's files were last read, unless that worktree is known to be gone. */
function useFilesHref(key: string) {
  const at = useLocal().layout.filesAt[key]
  const { roots, settled } = useFilesRoots(useProjects().find(p => p.key === key))
  const gone = settled && !roots.some(root => root.key === at?.root)
  return at && !gone ? projectFilesHref(at.root, at.rel) : projectFilesHref(key)
}

/** A session just started, shown in the preview tab. */
function NewSession({ projectKey }: { projectKey: string }) {
  const project = useProjects().find(p => p.key === projectKey)
  const navigate = useNavigate()
  const { href } = useTabActions()
  // Starting takes a while: the tab opens where the user is by then.
  const hrefNow = useRef(href)
  useEffect(() => {
    hrefNow.current = href
  })
  if (!project) return null
  // A shell's tab shows its terminal, and goes on showing it once an agent starts there.
  const open = (mid: string, paneId: string, shell: boolean) =>
    navigate(hrefNow.current(sessionTabId(mid, paneId), withTerminal('', shell)))
  return <NewSessionMenu project={project} onStarted={open} />
}

type Section = 'sessions' | 'files' | 'skills'

function ListHead({ project, section }: { project: string; section: Section }) {
  const t = useI18n()
  const { search } = useLocation()
  const filesHref = useFilesHref(project)
  const tab = (shown: boolean, pathname: string, label: string) => (
    <Link
      to={{ pathname, search }}
      aria-current={shown ? 'page' : undefined}
      className={`${TAB} ${shown ? SHOWN : 'font-medium text-muted'}`}
    >
      {label}
    </Link>
  )
  return (
    <div className={`${BAR} gap-3.5 pr-2 pl-11`}>
      {tab(section === 'sessions', projectHref(project), t('workbench.sessions'))}
      {tab(section === 'files', filesHref, t('workbench.files'))}
      {tab(section === 'skills', projectSkillsHref(project), t('workbench.skills'))}
      <span className="ml-auto">
        <NewSession key={project} projectKey={project} />
      </span>
    </div>
  )
}

export function ListColumn() {
  const { pathname } = useLocation()
  const key = rootKeyOf(pathname)
  const files = filesOf(pathname)
  const skills = skillsOf(pathname)
  if (!key) return <div className={BAR} />
  const project = parseRootKey(key).project
  const section: Section = files ? 'files' : skills ? 'skills' : 'sessions'
  return (
    <>
      <ListHead project={project} section={section} />
      {files ? (
        <Suspense>
          {/* At a file's address, about to become its tab, the tree is at its directory. */}
          <FilesPanel key={project} rootKey={key} at={dirOf(files['*'] ?? '')} />
        </Suspense>
      ) : skills ? (
        <Suspense>
          <SkillsPanel key={project} projectKey={project} />
        </Suspense>
      ) : (
        <SessionsPanel key={project} projectKey={project} />
      )}
    </>
  )
}
