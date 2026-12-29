// What `@` offers in the reply box: the files of the agent's project and the other roles on its
// machine. `@` is only a way to find them: a role goes in as `[isbell role: <name>]`, which
// isbell-tools tells an agent how to look up, and a file as its path from the agent's directory.
// What the agent does with a role, read its sessions or write to it, is its own call.

import type { Entry } from '../files/remote'

/** A role offered: running now (`live`) or not, whether it belongs to the current project (`here`),
 * the agent that runs or ran it, where, and when it ran last. */
export type MentionRole = {
  name: string
  live: boolean
  here?: boolean
  kind?: string
  where?: string
  at?: number
}

export type MentionItem =
  | { type: 'role'; role: MentionRole }
  | { type: 'file'; path: string }
  | { type: 'dir'; path: string }

/** Filter tab in the `@` menu: all categories together, files only, or roles only. */
export type MentionScope = 'all' | 'files' | 'roles'

export const MENTION_SCOPES: readonly MentionScope[] = ['all', 'files', 'roles']

/** Cycles to the next or previous category tab. */
export function stepScope(scope: MentionScope, delta: -1 | 1): MentionScope {
  const i = MENTION_SCOPES.indexOf(scope)
  return MENTION_SCOPES[(i + delta + MENTION_SCOPES.length) % MENTION_SCOPES.length] ?? 'all'
}

/** Where `@` and what follows it stand, as the caret leaves them: `start` is the `@`'s index. */
export type Typing = { start: number; query: string }

/** Default cap for `fileItems` when no explicit limit is given. */
export const MAX_FILES = 8
/** Cap per category in the combined `all` view so files and roles are both visible at once. */
export const MAX_FILES_IN_ALL = 4
export const MAX_SEARCH_FILES_IN_ALL = 6
export const MAX_ROLES_IN_ALL = 3
/** Cap when viewing the dedicated `files` tab or browsing inside a directory. */
export const MAX_FILES_IN_SINGLE = 16
/** Cap for root directory listings in `files` view so very large folders stay responsive. */
export const MAX_ROOT_FILES = 100

const TYPING = /(^|\s)@([^\s@]*)$/

/** The `@` being typed before the caret: one at the start of a word, with no space after it. */
export function typingMention(text: string, caret: number): Typing | undefined {
  const before = text.slice(0, caret)
  const m = TYPING.exec(before)
  if (!m) return undefined
  const query = m[2] ?? ''
  return { start: before.length - query.length - 1, query }
}

/** How a role is named to an agent. */
export const roleRef = (name: string) => `[isbell role: ${name}]`

/** A path as an agent reads it: quoted when it has spaces. */
export const pathRef = (path: string) => (/\s/.test(path) ? `"${path}"` : path)

const rank = (name: string, query: string) => {
  const n = name.toLowerCase()
  return n.startsWith(query) ? 0 : n.includes(query) ? 1 : -1
}

/** The roles whose names have `query` in them, `self` left out: those running first, then those in
 * the current project (`here`), then those whose names start with `query`. */
export function roleItems(roles: readonly MentionRole[], query: string, self?: string): MentionItem[] {
  const q = query.toLowerCase()
  const me = self?.toLowerCase()
  return roles
    .filter(r => r.name.toLowerCase() !== me)
    .map(role => ({ role, r: rank(role.name, q) }))
    .filter(({ r }) => r >= 0)
    .sort(
      (a, b) =>
        Number(b.role.live) - Number(a.role.live) ||
        Number(Boolean(b.role.here)) - Number(Boolean(a.role.here)) ||
        a.r - b.r,
    )
    .map(({ role }) => ({ type: 'role' as const, role }))
}

/** Immediate directory entries of `cwd` (from `isbell.file.list`) as mention items: non-hidden
 * entries before dotfiles, directories before files, then by name. */
export function rootFileItems(
  entries: readonly Pick<Entry, 'name' | 'kind'>[],
  limit = MAX_ROOT_FILES,
): MentionItem[] {
  return entries
    .filter((e): e is Pick<Entry, 'name'> & { kind: 'dir' | 'file' } => e.kind === 'dir' || e.kind === 'file')
    .sort((a, b) => {
      const dot = Number(a.name.startsWith('.')) - Number(b.name.startsWith('.'))
      if (dot !== 0) return dot
      const dir = Number(a.kind !== 'dir') - Number(b.kind !== 'dir')
      if (dir !== 0) return dir
      const lowerA = a.name.toLowerCase()
      const lowerB = b.name.toLowerCase()
      if (lowerA !== lowerB) return lowerA < lowerB ? -1 : 1
      return a.name < b.name ? -1 : a.name > b.name ? 1 : 0
    })
    .slice(0, limit)
    .map(e => ({ type: e.kind, path: e.name }))
}

const depth = (path: string) => path.split('/').length
const lastPart = (path: string) => path.slice(path.lastIndexOf('/') + 1)

/** The files and directories for `query` among the paths a search found (files only, shallow
 * first). Ending in `/`, the query names a directory: what is right inside it. Otherwise the
 * directories it is in the name of (in the path of, when it has a '/') come with the files, the
 * shallow first. */
export function fileItems(paths: readonly string[], query: string, limit = MAX_FILES): MentionItem[] {
  const q = query.toLowerCase()
  const dirs = new Set<string>()
  const files: string[] = []
  if (q.endsWith('/')) {
    for (const path of paths) {
      if (!path.toLowerCase().startsWith(q)) continue
      const rest = path.slice(q.length)
      const cut = rest.indexOf('/')
      if (cut < 0) files.push(path)
      else dirs.add(path.slice(0, q.length + cut))
    }
  } else {
    // With a '/' in it, the query is part of a path; without, of a directory's own name.
    const slashed = q.includes('/')
    for (const path of paths) {
      const parts = path.split('/')
      for (let i = 1; i < parts.length; i++) {
        const dir = parts.slice(0, i).join('/')
        if ((slashed ? dir : lastPart(dir)).toLowerCase().includes(q)) dirs.add(dir)
      }
      if (path.toLowerCase().includes(q)) files.push(path)
    }
  }
  const items: Extract<MentionItem, { path: string }>[] = [
    ...[...dirs].map(path => ({ type: 'dir' as const, path })),
    ...files.map(path => ({ type: 'file' as const, path })),
  ]
  // Stable: at the same depth directories stay before files, each in the order found.
  return items
    .map((item, i) => ({ item, i, d: depth(item.path) }))
    .sort((a, b) => a.d - b.d || a.i - b.i)
    .slice(0, limit)
    .map(({ item }) => item)
}

export type MentionSection = {
  kind: 'files' | 'roles'
  items: MentionItem[]
  total: number
  truncated: boolean
}

export type MentionView = {
  effectiveScope: MentionScope
  sections: MentionSection[]
  items: MentionItem[]
  fileCount: number
  roleCount: number
}

/** Builds the visible sections (files first, roles second) and flat selectable items for the active
 * scope and query. Queries containing `/` narrow straight to files so path browsing is not
 * cluttered by unrelated roles. */
export function buildMentionView({
  scope,
  query,
  roles,
  files,
}: {
  scope: MentionScope
  query: string
  roles: readonly MentionItem[]
  files: readonly MentionItem[]
}): MentionView {
  const isPathQuery = query.includes('/')
  const matchingRoles = isPathQuery ? [] : roles
  const effectiveScope: MentionScope = isPathQuery ? 'files' : scope

  let shownFiles: MentionItem[] = []
  let shownRoles: MentionItem[] = []
  if (effectiveScope === 'files') {
    shownFiles = [...files]
  } else if (effectiveScope === 'roles') {
    shownRoles = [...matchingRoles]
  } else {
    shownFiles = files.slice(0, query ? MAX_SEARCH_FILES_IN_ALL : MAX_FILES_IN_ALL)
    shownRoles = matchingRoles.slice(0, MAX_ROLES_IN_ALL)
  }

  const sections: MentionSection[] = []
  if (shownFiles.length) {
    sections.push({
      kind: 'files',
      items: shownFiles,
      total: files.length,
      truncated: effectiveScope === 'all' && files.length > shownFiles.length,
    })
  }
  if (shownRoles.length) {
    sections.push({
      kind: 'roles',
      items: shownRoles,
      total: matchingRoles.length,
      truncated: effectiveScope === 'all' && matchingRoles.length > shownRoles.length,
    })
  }

  return {
    effectiveScope,
    sections,
    items: sections.flatMap(s => s.items),
    fileCount: files.length,
    roleCount: matchingRoles.length,
  }
}

/** The words with `item` put where `@query` is, and where the caret goes. A directory stays an `@`
 * being typed, to go on into it, unless a space or `@` in its path would end that: then it goes in
 * as a path. */
export function applyMention(text: string, at: Typing, item: MentionItem): { text: string; caret: number } {
  const end = at.start + 1 + at.query.length
  const into = item.type === 'dir' && !/[\s@]/.test(item.path)
  const put = into
    ? `@${item.path}/`
    : `${item.type === 'role' ? roleRef(item.role.name) : pathRef(item.type === 'dir' ? `${item.path}/` : item.path)} `
  // A space already after it is not doubled.
  const after = text.slice(end)
  const words = put.endsWith(' ') && after.startsWith(' ') ? put.slice(0, -1) : put
  return { text: text.slice(0, at.start) + words + after, caret: at.start + put.length }
}

/** A role, or a message (`M12`), named in what was sent. */
export type RefPiece = { role: string; text: string } | { message: string; text: string }

const REF = /\[isbell (role|message): ([^\]\n]+)\]/g

/** `text` cut into its plain runs and the roles and messages named in it. */
export function splitRefs(text: string): (string | RefPiece)[] {
  const pieces: (string | RefPiece)[] = []
  let from = 0
  for (const m of text.matchAll(REF)) {
    if (m.index > from) pieces.push(text.slice(from, m.index))
    const name = (m[2] ?? '').trim()
    pieces.push(m[1] === 'role' ? { role: name, text: m[0] } : { message: name, text: m[0] })
    from = m.index + m[0].length
  }
  if (from < text.length) pieces.push(text.slice(from))
  return pieces
}
