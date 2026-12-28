// A machine's projects are the directories it lists (model/project-config); until it lists any, the
// roots of the directories where an agent or a shell is running, or where Isbell's hook recorded a
// session. A directory's root is the git repository it is in, or the directory itself when it is in
// none; only the pane's own directory decides, never the panes around it. A pane outside everything
// listed stands in a project of its own, not listed.

import { agentKindName, shownName } from './agent-name'
import { isAbsPath, isUnder, toWire, trimSlash } from './files/paths'
import type { Shell } from './herdr'
import type { Roots } from './sessions'
import type { MachineEntry } from './space'
import type { AgentStatus } from './state'

export type Session = {
  mid: string
  paneId: string
  /** What its tab is called: its title, else its fallback; see `shownName`. Not its role. */
  name: string
  /** The role its session took, who it is (`isbell role name`): shown apart from its title. */
  role?: string
  /** Its name in herdr, when it has one: a handle the CLI finds it by. */
  herdrName?: string
  kind?: string
  status: AgentStatus
  /** Milliseconds on the gateway's clock. */
  statusSince: number
  /** Its title, as last pulled: the one the user gave its pane, else the task its terminal names. */
  title?: string
  /** What it is on now, as it or its lead put it (`isbell agent label`). */
  label?: string
  unread: boolean
  /** Where the agent works, when it said. */
  cwd?: string
  /** Its place among its machine's agents, as herdr lists them. */
  nth: number
}

export type Project = {
  key: string
  mid: string
  machine: string
  online: boolean
  path: string
  /** `path` with the machine's home shown as `~`. */
  display: string
  name: string
  /** Whether it is one of the machine's projects, rather than a directory where something happens
   * to run. Where a machine lists none yet, those with something running count. */
  configured: boolean
  sessions: Session[]
  shells: Shell[]
  /** When a session recorded in it was last active, if any was. */
  updated?: number
}

/** Whether anything runs in the project. */
export const hasPanes = (p: Project) => p.sessions.length > 0 || p.shells.length > 0

/** When each session was last looked at: its statusSince at the time, by `paneKey`. */
export type Seen = Record<string, number>

export const paneKey = (mid: string, paneId: string) => `${mid}/${paneId}`
/** A directory on a machine, as the repositories found for directories are kept. */
export const dirKey = (mid: string, dir: string) => `${mid}:${dir}`

/** FNV-1a, 32 bits, in base 36. */
const hash = (text: string) =>
  [...text]
    .reduce((h, c) => Math.imul(h ^ (c.codePointAt(0) ?? 0), 0x01000193) >>> 0, 0x811c9dc5)
    .toString(36)

/** A project's key, plain enough to stand in an address as it is: its directory's name, in letters,
 * digits and '-', and a hash of the machine and the path, which tells apart projects of one name. */
export function projectKey(mid: string, path: string) {
  const slug = (path.split('/').pop() ?? '')
    .replace(/[^A-Za-z\d]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32)
  const tail = hash(dirKey(mid, path))
  return slug ? `${slug}-${tail}` : tail
}

// A Unix home, or a Windows profile directory (`C:/Users/me`).
const HOME = /^(?:\/(?:Users|home)|[A-Z]:\/Users)\/[^/]+/

/** The home directory as it shows in a machine's paths, if any does. */
export const homeOf = (paths: string[]): string | undefined => paths.map(p => HOME.exec(p)?.[0]).find(Boolean)

/** The repository roots found for the directories machines report, by `dirKey(mid, cwd)`. */
export type Repos = Readonly<Record<string, string>>

/** `path` with the home directory written `~`. */
export const tildify = (path: string, home: string | undefined) =>
  home && (path === home || path.startsWith(`${home}/`)) ? `~${path.slice(home.length)}` : path

/** The deepest of `listed` that holds `dir`, if any does. */
const holderOf = (dir: string, listed: string[]) =>
  listed.filter(path => isUnder(dir, path)).sort((a, b) => b.length - a.length)[0]

/** Ordered by machine, so the projects of a machine stand together; then those it lists, as it lists
 * them; then those with panes by name, so each keeps its place as its sessions change; then the rest,
 * the last active first. `recorded`: the roots of each machine's recorded sessions, by machine id.
 * `listed`: the directories of each machine that lists its projects, by machine id. `titles`: the
 * task of each agent's pane, by machine id and pane id. `bookRoles`: the role of each agent's pane
 * where its gateway gives none (`roles.ts` `bookRoles`), by machine id and pane id. */
export function deriveProjects(
  machines: MachineEntry[],
  shells: Shell[],
  seen: Seen,
  repos: Repos,
  recorded: Readonly<Record<string, Roots>> = {},
  listed: Readonly<Record<string, string[]>> = {},
  titles: Readonly<Record<string, Record<string, string>>> = {},
  bookRoles: Readonly<Record<string, Record<string, string>>> = {},
): Project[] {
  const rank = (p: Project) => {
    const at = listed[p.mid]?.indexOf(p.path) ?? -1
    return at < 0 ? Number.MAX_SAFE_INTEGER : at
  }
  return machines
    .flatMap(({ state, online }) => {
      const mid = state.machine.id
      const paths = listed[mid]
      // A directory listed may be inside a repository, or hold it: a pane's own directory goes first.
      const rootOf = (cwd: string | undefined) => {
        if (!cwd) return ''
        const dir = trimSlash(cwd)
        const root = repos[dirKey(mid, cwd)] ?? dir
        return (paths && (holderOf(dir, paths) ?? holderOf(root, paths))) ?? root
      }
      const agents = state.agents.map((a, nth) => ({
        ...a,
        nth,
        role: a.role ?? bookRoles[mid]?.[a.paneId],
        cwd: trimSlash(a.cwd ?? ''),
        root: rootOf(a.cwd),
        title: titles[mid]?.[a.paneId],
      }))
      const mine = shells
        .filter(s => s.mid === mid)
        .map(s => ({ shell: { ...s, cwd: trimSlash(s.cwd) }, root: rootOf(s.cwd) }))
      const kept = recorded[mid] ?? {}
      const running = [...agents.map(a => a.root), ...mine.map(s => s.root)]
      const roots = [...new Set([...running, ...(paths ?? Object.keys(kept))])]
      const home = homeOf(roots)
      return roots.map(path => ({
        key: projectKey(mid, path),
        ...(kept[path] ? { updated: kept[path].updated } : {}),
        mid,
        machine: state.machine.name,
        online,
        path,
        display: path ? tildify(path, home) : '?',
        name: path.split('/').pop() || path || state.machine.name,
        configured: (paths ?? running).includes(path),
        sessions: agents
          .filter(a => a.root === path)
          .map(a => ({
            mid,
            paneId: a.paneId,
            name: shownName(a.title, a.name, a.kind, a.paneId),
            ...(a.role ? { role: a.role } : {}),
            ...(a.name ? { herdrName: a.name } : {}),
            ...(a.cwd ? { cwd: a.cwd } : {}),
            ...(a.kind ? { kind: a.kind } : {}),
            status: a.status,
            statusSince: a.statusSince,
            ...(a.title ? { title: a.title } : {}),
            ...(a.label ? { label: a.label } : {}),
            unread: a.status === 'done' && a.statusSince > (seen[paneKey(mid, a.paneId)] ?? 0),
            nth: a.nth,
          })),
        shells: mine.filter(s => s.root === path).map(s => s.shell),
      }))
    })
    .sort(
      (a, b) =>
        a.machine.localeCompare(b.machine) ||
        a.mid.localeCompare(b.mid) ||
        rank(a) - rank(b) ||
        Number(hasPanes(b)) - Number(hasPanes(a)) ||
        (hasPanes(a) ? 0 : (b.updated ?? 0) - (a.updated ?? 0)) ||
        a.name.localeCompare(b.name) ||
        a.path.localeCompare(b.path),
    )
}

/** How many of a project's sessions ask for an answer. */
export const asking = (p: Project) => p.sessions.filter(s => s.status === 'blocked').length

/** Blocked sessions first, then finished ones not yet looked at; newest first within each. Only on
 * machines that are online: what an offline one last reported cannot be answered. */
export const needs = (projects: Project[]): Session[] =>
  projects
    .filter(p => p.online)
    .flatMap(p => p.sessions)
    .filter(s => s.status === 'blocked' || s.unread)
    .sort(
      (a, b) =>
        Number(b.status === 'blocked') - Number(a.status === 'blocked') || b.statusSince - a.statusSince,
    )

/** Those whose files can be browsed: the ones listed, and the other directories agents run in. */
export const browsable = (projects: Project[]): Project[] =>
  projects.filter(p => p.path && (p.configured || p.sessions.length > 0))

/** Of the projects online, the one last active. */
export const latestOnline = (projects: Project[]): Project | undefined =>
  projects.filter(p => p.online).sort((a, b) => (b.updated ?? 0) - (a.updated ?? 0))[0]

/** A session with the project it runs in. */
export type Placed = { session: Session; project: Project }

export const placedKey = ({ session }: Placed) => `${session.mid}/${session.paneId}`

/** Which project, machine and agent a session is, in a line. */
export const placedWhere = ({ session, project }: Placed) =>
  [project.configured ? project.name : project.display, project.machine, agentKindName(session.kind)]
    .filter(Boolean)
    .join(' · ')

/** Every agent, by what it is doing; each is in exactly one lane. */
/** A plain shell in a project. */
export type PlacedShell = { shell: Shell; project: Project }

export type Lanes = {
  asking: Placed[]
  finished: Placed[]
  running: Placed[]
  /** The rest on machines that are online: read, idle, or of unknown status. */
  standing: Placed[]
  /** Everything on machines that are offline, whatever they last reported. */
  offline: Placed[]
  /** The plain shells on machines that are online, by project. */
  shells: PlacedShell[]
}

/** How an agent stands as its dot shows it, by its lane: one done whose end was seen stands by. */
export const laneStatus = ({ status, unread }: Session): AgentStatus =>
  status === 'done' && !unread ? 'idle' : status

/** The lanes that wait on you list the longest waiting first; the ones standing, the latest. */
export function lanes(projects: Project[]): Lanes {
  const placed = projects
    .flatMap(project => project.sessions.map(session => ({ session, project })))
    .sort((a, b) => a.session.statusSince - b.session.statusSince)
  const live = placed.filter(p => p.project.online)
  const has = (p: Placed, status: AgentStatus) => p.session.status === status
  return {
    asking: live.filter(p => has(p, 'blocked')),
    finished: live.filter(p => has(p, 'done') && p.session.unread),
    running: live.filter(p => has(p, 'working')),
    standing: live
      .filter(p => (has(p, 'done') && !p.session.unread) || has(p, 'idle') || has(p, 'unknown'))
      .reverse(),
    offline: placed.filter(p => !p.project.online).reverse(),
    shells: projects
      .filter(p => p.online)
      .flatMap(project => project.shells.map(shell => ({ shell, project }))),
  }
}

/** The agents on the machines online as lists show them: by machine, each one's in herdr's order
 * reversed, the last opened first. How they stand does not move them. */
export const openedOrder = (projects: Project[]): Placed[] =>
  projects
    .filter(p => p.online)
    .flatMap(project => project.sessions.map(session => ({ session, project })))
    .sort(
      (a, b) =>
        a.project.machine.localeCompare(b.project.machine) ||
        a.session.mid.localeCompare(b.session.mid) ||
        b.session.nth - a.session.nth,
    )

/** The agents of `keys` that run on machines online, in the order of `keys`. */
export function placedOf(projects: Project[], keys: readonly string[]): Placed[] {
  const placed = new Map(openedOrder(projects).map(p => [placedKey(p), p]))
  return keys.flatMap(key => placed.get(key) ?? [])
}

export type Pane = { session: Session } | { shell: Shell }

export type Found = { project: Project; name: string; pane: Pane }

/** The project a pane belongs to, and what to call it: the agent's name, or the shell's pane, as a
 * shell's title may read like another's. */
export const locate = (projects: Project[], mid: string, paneId: string): Found | undefined =>
  projects
    .filter(p => p.mid === mid)
    .flatMap((project): Found[] => {
      const session = project.sessions.find(s => s.paneId === paneId)
      const shell = project.shells.find(s => s.paneId === paneId)
      if (session) return [{ project, name: session.name, pane: { session } }]
      return shell ? [{ project, name: paneId, pane: { shell } }] : []
    })[0]

export type DirJudgement = { kind: 'none' } | { kind: 'bad' } | { kind: 'dir'; dir: string }

/** What a directory typed for machine `mid` is: nothing yet, not a full path, or the directory.
 * Whether it is there is the machine's call. */
export function judgeDir(projects: Project[], mid: string, input: string): DirJudgement {
  const typed = trimSlash(toWire(input.trim()))
  if (!typed) return { kind: 'none' }
  if (!isAbsPath(typed) && !typed.startsWith('~')) return { kind: 'bad' }
  return { kind: 'dir', dir: expandHome(projects, mid, typed) }
}

const projectsOf = (projects: Project[], mid: string) => projects.filter(p => p.mid === mid && p.path)

/** `typed` with a leading ~ as machine `mid`'s home, as its projects show it; unchanged when no
 * home shows. */
export function expandHome(projects: Project[], mid: string, typed: string): string {
  const home = homeOf(projectsOf(projects, mid).map(p => p.path))
  return typed.startsWith('~') && home ? home + typed.slice(1) : typed
}

/** How directory `dir` stands among machine `mid`'s projects: one itself, and how many it holds. */
export function projectsAt(projects: Project[], mid: string, dir: string) {
  const paths = projectsOf(projects, mid).map(p => p.path)
  return { is: paths.includes(dir), holds: paths.filter(p => p.startsWith(`${dir}/`)).length }
}
