// What Isbell keeps, all in this browser: the space key, settings, what has been looked at, and
// where each project was left; replies not sent are in core/drafts. Nothing goes to a server.

import { useSyncExternalStore } from 'react'
import {
  DEFAULT_APPEARANCE,
  type ReadingAppearance,
  readingAppearance,
} from '../components/renderers/markdown/appearance'
import { type ChatAppearance, chatAppearance, DEFAULT_CHAT } from '../model/chat/appearance'
import type { Seen } from '../model/projects'
import type { Tabs } from '../model/tabs'
import { DEFAULT_TERMINAL, type TerminalAppearance, terminalAppearance } from '../model/terminal-appearance'
import { forgetDrafts } from './drafts'

export type Prefs = {
  notify: boolean
  /** Pushes to this iPhone, with Isbell closed (core/push). */
  push: boolean
  theme: 'system' | 'light' | 'dark'
  lang: 'system' | 'en' | 'zh'
}

/** A view the right column can show, opened from the bar at its edge. */
export type RightView = 'tasks' | 'messages'

/** What the left column lists. */
export type LeftTab = 'agents' | 'projects'

export type Layout = {
  /** The left column shrunk to a rail of marks, whichever tab it is on. */
  leftShut: boolean
  left: LeftTab
  /** How wide the left column is on each of its tabs, in pixels. */
  leftWidth: Record<LeftTab, number>
  /** How wide the sessions column opens, in pixels. */
  listWidth: number
  /** Whether the sessions column is folded away, beside each of the left column's tabs. */
  listShut: Record<LeftTab, boolean>
  /** The views open in the right column, in their order; none, and the column is folded away. */
  rightViews: RightView[]
  /** The folders open in each files tree (relative to its root), by root key: a project's own key
   * for its directory, or another worktree's. */
  files: Record<string, string[]>
  /** Where each project's files were last read, by project key: the root's key and the directory
   * under it, ending in '/' ('' for the root). */
  filesAt: Record<string, { root: string; rel: string }>
  /** Whether long lines of source wrap. */
  wrap: boolean
  /** The same on a phone, where they wrap unless told otherwise. */
  wrapOnPhone: boolean
  /** The project whose files a phone last browsed, by its key: its Files tab shows them. */
  filesTab: string | null
  /** Which agents the left column shows. */
  activeFilter: 'all' | 'blocked' | 'working' | 'finished' | 'idle'
  /** What the left column's Agents has folded: machines by id (`machine:<mid>`), teams by their
   * machine and their lead's role (`team:<mid>:<role in lower case>`), which outlives its sessions. */
  agentFolds: string[]
  /** What the right column's Tasks has turned from how it stands at first: machines (`machine:<mid>`)
   * and goals (`goal:<mid>:<id>`) folded, a machine's ended goals (`ended:<mid>`) shown. */
  taskToggles: string[]
  /** Which the right column's Tasks shows: what is being done now, or the goals. */
  tasksTab: 'now' | 'goals'
  /** The task opened on the All tasks page, by machine and number; kept for it to stay open. */
  taskPick: { mid: string; id: number } | null
  /** Whether a project's list shows the sessions hidden from it. */
  hiddenShown: boolean
  /** Whether the left column's Agents shows the user's agent shares over its list. */
  agentSharesOpen: boolean
}

/** How documents read in the files view. */
export type Reader = ReadingAppearance & {
  /** The outline shown beside a document, where there is room for it. */
  outline: boolean
}

export type Local = {
  key: string | null
  prefs: Prefs
  seen: Seen
  /** Whether each session was last viewed in its terminal rather than its chat, by pane key. */
  terminalViews: Record<string, boolean>
  layout: Layout
  reader: Reader
  /** How the chat reads, in every session. */
  chat: ChatAppearance
  /** How the terminal looks on desktop, in every session. */
  terminal: TerminalAppearance
  /** The tabs open in each project, by project key, read back by `restore` in model/tabs. */
  projectTabs: Record<string, Tabs>
  /** Where each project was last left, as an address, by project key. */
  projectAt: Record<string, string>
  /** The project last looked at. */
  lastProject: string | null
  /** The agent last started on a phone. */
  lastAgent: string | null
  /** What each machine last listed as its projects, by machine id, for while it is offline. */
  projectPaths: Record<string, string[]>
  /** The agents shown in a tab or the peek, by pane key, the latest first. */
  agentsShown: string[]
  /** The keys of the agent shares joined here, whose agents the left column's Agents shows. */
  sharesJoined: string[]
}

const DEFAULTS: Local = {
  key: null,
  prefs: { notify: false, push: false, theme: 'system', lang: 'system' },
  seen: {},
  terminalViews: {},
  layout: {
    leftShut: false,
    left: 'agents',
    leftWidth: { agents: 320, projects: 196 },
    listWidth: 268,
    listShut: { agents: true, projects: false },
    rightViews: [],
    files: {},
    filesAt: {},
    wrap: false,
    wrapOnPhone: true,
    filesTab: null,
    activeFilter: 'all',
    agentFolds: [],
    taskToggles: [],
    tasksTab: 'now',
    taskPick: null,
    hiddenShown: false,
    agentSharesOpen: false,
  },
  reader: { ...DEFAULT_APPEARANCE, outline: true },
  chat: DEFAULT_CHAT,
  terminal: DEFAULT_TERMINAL,
  projectTabs: {},
  projectAt: {},
  lastProject: null,
  lastAgent: null,
  projectPaths: {},
  agentsShown: [],
  sharesJoined: [],
}

const FIELDS = Object.keys(DEFAULTS) as (keyof Local)[]
const storageKey = (field: keyof Local) => `isbell.${field}`

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

function read<K extends keyof Local>(field: K): Local[K] {
  try {
    const raw = localStorage.getItem(storageKey(field))
    if (raw === null) return DEFAULTS[field]
    const saved: unknown = JSON.parse(raw)
    // Settings saved before a newer setting existed get its default.
    const fallback: unknown = DEFAULTS[field]
    return (isRecord(fallback) && isRecord(saved) ? { ...fallback, ...saved } : saved) as Local[K]
  } catch (err) {
    console.warn(`could not read ${field}; using the default`, err)
    return DEFAULTS[field]
  }
}

function write(field: keyof Local, value: unknown) {
  try {
    localStorage.setItem(storageKey(field), JSON.stringify(value))
  } catch (err) {
    console.warn(`could not save ${field}`, err)
  }
}

export const RIGHT_VIEWS: RightView[] = ['tasks', 'messages']

const loaded = Object.fromEntries(FIELDS.map(f => [f, read(f)])) as Local
// The reading settings are checked one by one: an old or broken value falls back alone.
const savedReader: Record<string, unknown> = isRecord(loaded.reader) ? loaded.reader : {}
// The filter of the roles no agent runs, which are listed no longer, shows all.
const away = (loaded.layout.activeFilter as string) === 'away'
let current: Local = {
  ...loaded,
  layout: {
    ...loaded.layout,
    ...(away ? { activeFilter: 'all' } : {}),
    // The agents were a view of the right column before they had the left one's first tab.
    rightViews: Array.isArray(loaded.layout.rightViews)
      ? loaded.layout.rightViews.filter(v => RIGHT_VIEWS.includes(v))
      : [],
  },
  reader: { ...readingAppearance(savedReader), outline: savedReader.outline !== false },
  chat: chatAppearance(isRecord(loaded.chat) ? loaded.chat : {}),
  terminal: terminalAppearance(isRecord(loaded.terminal) ? loaded.terminal : {}),
}
const listeners = new Set<() => void>()

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Applies `change` and saves the fields it touched. */
export function updateLocal(change: (l: Local) => Partial<Local>) {
  const patch = change(current)
  current = { ...current, ...patch }
  for (const field of Object.keys(patch) as (keyof Local)[]) write(field, current[field])
  for (const listener of listeners) listener()
}

const getLocal = () => current

// Another tab joined or left a share: taken in here, or the next change here would undo it. The rest
// stays each tab's own.
if (typeof window !== 'undefined')
  window.addEventListener('storage', e => {
    if (e.key !== storageKey('sharesJoined')) return
    current = { ...current, sharesJoined: read('sharesJoined') }
    for (const listener of listeners) listener()
  })

export const setActiveFilter = (activeFilter: Layout['activeFilter']) =>
  updateLocal(l => ({ layout: { ...l.layout, activeFilter } }))

export const toggleHiddenShown = () =>
  updateLocal(l => ({ layout: { ...l.layout, hiddenShown: !l.layout.hiddenShown } }))

export const joinShare = (key: string) =>
  updateLocal(l => ({
    sharesJoined: l.sharesJoined.includes(key) ? l.sharesJoined : [...l.sharesJoined, key],
  }))

export const leaveShare = (key: string) =>
  updateLocal(l => ({ sharesJoined: l.sharesJoined.filter(k => k !== key) }))

export const setAgentSharesOpen = (agentSharesOpen: boolean) =>
  updateLocal(l => ({ layout: { ...l.layout, agentSharesOpen } }))

export const toggleAgentFold = (key: string) =>
  updateLocal(l => {
    const folds = l.layout.agentFolds
    return {
      layout: {
        ...l.layout,
        agentFolds: folds.includes(key) ? folds.filter(k => k !== key) : [...folds, key],
      },
    }
  })

/** Opens these folds of the Agents list; those open stay so. */
export const openAgentFolds = (keys: readonly string[]) =>
  updateLocal(l => ({
    layout: { ...l.layout, agentFolds: l.layout.agentFolds.filter(k => !keys.includes(k)) },
  }))

export const toggleTaskKey = (key: string) =>
  updateLocal(l => {
    const keys = l.layout.taskToggles
    return {
      layout: {
        ...l.layout,
        taskToggles: keys.includes(key) ? keys.filter(k => k !== key) : [...keys, key],
      },
    }
  })

export const setTasksTab = (tasksTab: Layout['tasksTab']) =>
  updateLocal(l => ({ layout: { ...l.layout, tasksTab } }))

export const setTaskPick = (taskPick: Layout['taskPick']) =>
  updateLocal(l => ({ layout: { ...l.layout, taskPick } }))

export const toggleLeft = () => updateLocal(l => ({ layout: { ...l.layout, leftShut: !l.layout.leftShut } }))

export const setLeft = (left: LeftTab) => updateLocal(l => ({ layout: { ...l.layout, left } }))

/** How narrow and how wide the left column goes on each of its tabs: no narrower than the two tabs fit
 * in, with a count and the mark of an update. */
export const LEFT_WIDTH: Record<LeftTab, { min: number; max: number }> = {
  agents: { min: 220, max: 520 },
  projects: { min: 196, max: 400 },
}

export function setLeftWidth(tab: LeftTab, px: number) {
  const { min, max } = LEFT_WIDTH[tab]
  const width = Math.round(Math.min(max, Math.max(min, px)))
  updateLocal(l => ({ layout: { ...l.layout, leftWidth: { ...l.layout.leftWidth, [tab]: width } } }))
}

/** Notes how the user left the sessions column beside the left column's tab: folded or not, and how
 * wide, where that is known. */
export function rememberList(shut: boolean, width = current.layout.listWidth) {
  const { left, listShut, listWidth } = current.layout
  if (listShut[left] === shut && listWidth === width) return
  updateLocal(l => ({
    layout: { ...l.layout, listWidth: width, listShut: { ...l.layout.listShut, [left]: shut } },
  }))
}

/** `open` with `view` opened or closed; open ones keep their order. */
export const toggledViews = (open: RightView[], view: RightView) =>
  RIGHT_VIEWS.filter(v => (v === view ? !open.includes(v) : open.includes(v)))

export const setRightViews = (rightViews: RightView[]) =>
  updateLocal(l => ({ layout: { ...l.layout, rightViews } }))

const withOpenDirs = (project: string, change: (dirs: string[]) => string[]) =>
  updateLocal(l => ({
    layout: { ...l.layout, files: { ...l.layout.files, [project]: change(l.layout.files[project] ?? []) } },
  }))

/** Opens or closes a folder in a files tree, by its root's key. */
export const toggleDir = (root: string, dir: string) =>
  withOpenDirs(root, dirs => (dirs.includes(dir) ? dirs.filter(d => d !== dir) : [...dirs, dir]))

/** Opens these folders in a files tree, by its root's key, keeping the ones already open. */
export function openDirs(root: string, wanted: string[]) {
  const open = getLocal().layout.files[root]
  // Opening a file whose folders are open already saves nothing.
  if (open && wanted.every(d => open.includes(d))) return
  withOpenDirs(root, dirs => [...dirs, ...wanted.filter(d => !dirs.includes(d))])
}

/** Notes where the workbench stands in a project, as the project looked at last. */
export function rememberProjectAt(project: string, at: string) {
  if (current.lastProject === project && current.projectAt[project] === at) return
  updateLocal(l => ({ lastProject: project, projectAt: { ...l.projectAt, [project]: at } }))
}

/** The tabs a project was left with. */
export const tabsOf = (project: string): Tabs | undefined => current.projectTabs[project]

export const rememberTabs = (project: string, tabs: Tabs) =>
  updateLocal(l => ({ projectTabs: { ...l.projectTabs, [project]: tabs } }))

/** Notes where a project's files are being read. */
export function rememberFilesAt(project: string, root: string, rel: string) {
  const at = current.layout.filesAt[project]
  if (at?.root === root && at.rel === rel) return
  updateLocal(l => ({ layout: { ...l.layout, filesAt: { ...l.layout.filesAt, [project]: { root, rel } } } }))
}

export const toggleWrap = () => updateLocal(l => ({ layout: { ...l.layout, wrap: !l.layout.wrap } }))

export const toggleWrapOnPhone = () =>
  updateLocal(l => ({ layout: { ...l.layout, wrapOnPhone: !l.layout.wrapOnPhone } }))

/** The root a project's files were last browsed in, by its key, or its own directory. */
export const filesRootOf = (project: string) => current.layout.filesAt[project]?.root ?? project

/** Notes the project whose files a phone browses, and in which root. */
export function browseFiles(project: string, root: string) {
  rememberFilesAt(project, root, '')
  if (current.layout.filesTab !== project) updateLocal(l => ({ layout: { ...l.layout, filesTab: project } }))
}

export const setReader = (change: Partial<Reader>) =>
  updateLocal(l => ({ reader: { ...l.reader, ...change } }))

export const setChat = (change: Partial<ChatAppearance>) =>
  updateLocal(l => ({ chat: { ...l.chat, ...change } }))

export const setTerminal = (change: Partial<TerminalAppearance>) =>
  updateLocal(l => ({ terminal: { ...l.terminal, ...change } }))

/** Notes that a finished session was seen as it stood at `since`, which makes it read. */
export function markSeen(key: string, since: number) {
  if ((current.seen[key] ?? 0) >= since) return
  updateLocal(l => ({ seen: { ...l.seen, [key]: since } }))
}

/** `markSeen` for each at once. */
export function markAllSeen(entries: readonly { key: string; since: number }[]) {
  const later = entries.filter(({ key, since }) => (current.seen[key] ?? 0) < since)
  if (!later.length) return
  updateLocal(l => ({ seen: { ...l.seen, ...Object.fromEntries(later.map(e => [e.key, e.since])) } }))
}

/** More than are ever listed: some of them end, or go offline. */
const SHOWN_KEPT = 30

/** Notes the agent on screen, by its pane key, as the one shown last. */
export function rememberAgentShown(key: string) {
  if (current.agentsShown[0] === key) return
  updateLocal(l => ({ agentsShown: [key, ...l.agentsShown.filter(k => k !== key)].slice(0, SHOWN_KEPT) }))
}

/** Whether the session was last viewed in its terminal. */
export const lastInTerminal = (key: string) => current.terminalViews[key] === true

/** Notes the view the user last chose for a session, its terminal or its chat. */
export function rememberView(key: string, terminal: boolean) {
  if (lastInTerminal(key) === terminal) return
  updateLocal(l => ({ terminalViews: { ...l.terminalViews, [key]: terminal } }))
}

export const useLocal = () => useSyncExternalStore(subscribe, getLocal)

/** Leaving the space forgets everything, what older versions kept too. */
export function clearLocal() {
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith('isbell.')) localStorage.removeItem(key)
  } catch (err) {
    console.warn('could not forget what was kept', err)
  }
  forgetDrafts()
  current = DEFAULTS
  for (const listener of listeners) listener()
}

export function applyTheme(theme: Prefs['theme']) {
  if (theme === 'system') delete document.documentElement.dataset.theme
  else document.documentElement.dataset.theme = theme
}

const darkQuery = () =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-color-scheme: dark)')
    : undefined

const subscribeSystemDark = (listener: () => void) => {
  const query = darkQuery()
  if (!query) return () => {}
  query.addEventListener('change', listener)
  return () => query.removeEventListener('change', listener)
}

const getSystemDark = () => darkQuery()?.matches ?? false

/** Whether the OS color scheme is currently dark. */
export const useSystemDark = () => useSyncExternalStore(subscribeSystemDark, getSystemDark, () => false)
