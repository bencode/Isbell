// The kinds of tab, each with the pattern its ids match (a file's is `file/<root key>/<rel>`, one
// outside the project `outside/<project key>/<path>`, a session's or a shell's
// `session/<machine>/<pane>`, a session that ran `closed/<machine>/<agent>/<id>`, the goals `goals`):
// what one shows, and what it says in the bar. Another kind of tab is another line in KINDS.

import { FileText, History, type LucideIcon, Sparkles, SquareTerminal, Target } from 'lucide-react'
import { type ComponentType, lazy } from 'react'
import { matchPath, type Params, type To } from 'react-router'
import type { T } from '../../core/i18n'
import type { Lookup } from '../../core/session-records'
import { dirOf, isAbsPath, isUnder, nameOf, outsidePath, trimSlash } from '../../model/files/paths'
import { parseRootKey, projectHolding } from '../../model/files/worktrees'
import { locate, type Project } from '../../model/projects'
import type { AgentStatus } from '../../model/state'
import { sessionTabId, withTab, withTerminal } from '../../model/tabs'
import { projectHref } from '../../utils/hrefs'

/** What a tab's label is read from: the projects, the sessions recorded so far, and the translator. */
export type LabelFrom = {
  projects: Project[]
  lookup: Lookup
  t: T
}

type TabKind = {
  pattern: string
  Icon: LucideIcon
  Pane: ComponentType<{ id: string; params: Params }>
  /** What the tab says: its name, where it is from, and both at length; an agent's, how it stands. */
  label: (
    params: Params,
    from: LabelFrom,
  ) => { name: string; where: string; full: string; status?: AgentStatus }
}

// A file reads with the same libraries as a project's files, and loads them with its first tab.
const FilePane = lazy(() => import('../../features/files/file-tab').then(m => ({ default: m.FileTabPane })))
// A session brings its terminal, which loads with the first.
const SessionPane = lazy(() =>
  import('../../features/session/session-tab').then(m => ({ default: m.SessionTabPane })),
)
const ClosedPane = lazy(() =>
  import('../../features/session/closed-tab').then(m => ({ default: m.ClosedTabPane })),
)
const GoalsPane = lazy(() => import('./goals/goals-tab').then(m => ({ default: m.GoalsTab })))
const OutsidePane = lazy(() => import('./outside-tab').then(m => ({ default: m.OutsideTabPane })))
const SkillPane = lazy(() => import('./skill-tab').then(m => ({ default: m.SkillTabPane })))

/** The tab of every machine's goals and tasks. */
export const GOALS_TAB = 'goals'

const KINDS: TabKind[] = [
  {
    pattern: `/${GOALS_TAB}`,
    Icon: Target,
    Pane: GoalsPane,
    label: (_, { t }) => {
      const name = t('tasks.goals')
      return { name, where: '', full: name }
    },
  },
  {
    pattern: '/file/:key/*',
    Icon: FileText,
    Pane: FilePane,
    label: ({ key = '', '*': rel = '' }, { projects }) => {
      const at = parseRootKey(key)
      const project = projects.find(p => p.key === at.project)
      const [name, display] = [project?.name ?? at.project, project?.display ?? at.project]
      return at.branch === undefined
        ? { name: nameOf(rel), where: name, full: `${display}/${rel}` }
        : { name: nameOf(rel), where: `${name} · ${at.branch}`, full: `${display}@${at.branch}/${rel}` }
    },
  },
  {
    pattern: '/outside/:key/*',
    Icon: FileText,
    Pane: OutsidePane,
    label: ({ '*': rest = '' }) => {
      const path = outsidePath(rest)
      return { name: nameOf(path), where: nameOf(trimSlash(dirOf(path))), full: path }
    },
  },
  {
    // A pane's id may hold '/'.
    pattern: '/session/:mid/*',
    Icon: SquareTerminal,
    Pane: SessionPane,
    label: ({ mid = '', '*': paneId = '' }, { projects }) => {
      const found = locate(projects, mid, paneId)
      if (!found) return { name: paneId, where: '', full: paneId }
      const { project, name, pane } = found
      const full = `${name} · ${project.machine}:${project.display}`
      return 'session' in pane
        ? { name, where: project.name, full, status: pane.session.status }
        : { name: pane.shell.title ?? name, where: project.name, full }
    },
  },
  {
    pattern: '/closed/:mid/:agent/:id',
    Icon: History,
    Pane: ClosedPane,
    label: ({ mid = '', agent = '', id = '' }, { projects, lookup }) => {
      const line = lookup(mid, agent, id)
      // The deepest project it ran in, as projects may hold one another.
      const project = line
        ? projects
            .filter(p => p.mid === mid && isUnder(line.cwd, p.path))
            .sort((a, b) => b.path.length - a.path.length)[0]
        : undefined
      const name = line?.first ?? agent
      return {
        name,
        where: project?.name ?? '',
        full: project ? `${name} · ${project.machine}:${project.display}` : name,
      }
    },
  },
  {
    pattern: '/skill/:mid/*',
    Icon: Sparkles,
    Pane: SkillPane,
    label: ({ mid = '', '*': rest = '' }, { projects }) => {
      const dir = isAbsPath(rest) ? rest : `/${rest}`
      const name = nameOf(dir)
      const held = projectHolding(projects, mid, dir)
      const where = held ? held.project.name : '~/.agents/skills'
      return { name, where, full: `${name} · ${dir}` }
    },
  },
]

/** A file's tab, by the key of the root it is under. */
export const fileTabId = (key: string, rel: string) => `file/${key}/${rel}`

/** The tab of a file outside the project `key` names, by the tail of its address. */
export const outsideTabId = (key: string, rest: string) => `outside/${key}/${rest}`

/** A skill's tab, by its machine and absolute skill directory path. */
export const skillTabId = (mid: string, dir: string) => `skill/${mid}/${dir.replace(/^\/+/, '')}`

/** A session's tab in its project. */
export const sessionTabHref = (projectKey: string, mid: string, paneId: string, terminal: boolean): To => ({
  pathname: projectHref(projectKey),
  search: withTab(withTerminal('', terminal), sessionTabId(mid, paneId)),
})

/** The kind of tab `id` names, and what its pattern took from it; each part must name something. */
export function kindOf(id: string) {
  for (const kind of KINDS) {
    const match = matchPath(kind.pattern, `/${id}`)
    if (match && Object.values(match.params).every(Boolean)) return { kind, params: match.params }
  }
  return undefined
}

export const isTab = (id: string) => kindOf(id) !== undefined

export function TabPane({ id }: { id: string }) {
  const found = kindOf(id)
  return found ? <found.kind.Pane id={id} params={found.params} /> : null
}
