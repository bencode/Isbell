// Paths in a project's files: absolute on the machine, or relative to the project's root with '/'
// between segments ('' is the root itself). An absolute path is a Unix one, or a Windows one in the
// web's form: '/' between segments, its drive upper-case (`C:/Users/me`). A Windows machine says
// them its own way (`C:\Users\me`); `wirePaths` and `toWire` bring them to the web's.

/** A Windows drive's root at the start of a path, either way it is written: `C:/`, `C:\`. */
const DRIVE = /^[A-Za-z]:[\\/]/

/** Whether `path`, in the web's form, is absolute on its machine: `/…`, or `C:/…`. */
export const isAbsPath = (path: string) => path.startsWith('/') || /^[A-Z]:\//.test(path)

/** A Windows path, as a Windows machine writes it: `C:\x`, `c:/x`, `\\host\share`, `\\?\C:\x`. */
const WINDOWS = /^(?:[A-Za-z]:[\\/]|\\\\)/

/** `path` in the form the web reads a Windows one in: '/' between segments, its drive upper-case,
 * without the `\\?\` of a long path (`C:/x`, `//host/share`); any other as it is. */
export function toWire(path: string): string {
  if (!WINDOWS.test(path)) return path
  const slashed = path
    .replace(/^\\\\\?\\UNC\\/, '\\\\')
    .replace(/^\\\\\?\\/, '')
    .replaceAll('\\', '/')
  return DRIVE.test(slashed) ? slashed[0]?.toUpperCase() + slashed.slice(1) : slashed
}

/** A string that is a Windows path and nothing else: from its drive or share on, no line break and
 * nothing a path cannot hold (`<>:"|?*`), as a prompt or a screen of text would. */
const WHOLE_PATH = /^(?:[A-Za-z]:[\\/]|\\\\\?\\[A-Za-z]:\\|\\\\\?\\UNC\\|\\\\(?!\?))[^<>:"|?*\r\n]*$/

/** `value`, from a Windows machine, with each string in it that is a Windows path, at any depth,
 * in the web's form (`toWire`): a gateway or herdr there says `C:\x`. Text is left as it is. */
export function wirePaths<T>(value: T): T {
  if (typeof value === 'string') return (WHOLE_PATH.test(value) ? toWire(value) : value) as T
  if (Array.isArray(value)) return value.map(wirePaths) as T
  if (value && typeof value === 'object')
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, wirePaths(v)])) as T
  return value
}

/** Whether `path`, as the web reads it, is on a Windows machine: it starts at a drive. */
export const onDrive = (path: string) => /^[A-Z]:\//.test(path)

/** `path` without the '/' it ends in; a root keeps its own. */
export const trimSlash = (path: string) => {
  if (!path) return path
  const bare = path.replace(/\/+$/, '')
  return bare === '' || /^[A-Z]:$/.test(bare) ? `${bare}/` : bare
}

/** Whether `dir` is `top` or below it; nothing is below a root (`/`, `C:/`) but the root itself. */
export const isUnder = (dir: string, top: string) => dir === top || dir.startsWith(`${top}/`)

/** What a `file:` URL names, the rest as it is: `file:///x` → `/x`, `file:///C:/x` → `C:/x`. */
export const fromFileUrl = (url: string) =>
  url.replace(/^file:\/\/(?:localhost)?(?:\/(?=[A-Za-z]:\/))?(?=\/|[A-Za-z]:\/)/i, '')

/** `rel` under the absolute `root`. */
export const join = (root: string, rel: string) => (rel ? `${root.replace(/\/+$/, '')}/${rel}` : root)

/** Where `abs` sits under `root`, or undefined when it is outside it. */
export function relative(root: string, abs: string): string | undefined {
  const base = root.replace(/\/+$/, '')
  if (abs === base || abs === root) return ''
  return abs.startsWith(`${base}/`) ? abs.slice(base.length + 1) : undefined
}

/** The directories above `rel`, outermost first: `a/b/c` → `a`, `a/b`. */
export const ancestors = (rel: string): string[] =>
  rel
    .split('/')
    .slice(0, -1)
    .map((_, i, dirs) => dirs.slice(0, i + 1).join('/'))

export const nameOf = (rel: string) => rel.slice(rel.lastIndexOf('/') + 1)

/** The directory `rel` is in, ending in '/' ('' for the root); a directory's own, ending in '/'. */
export const dirOf = (rel: string) => rel.slice(0, rel.lastIndexOf('/') + 1)

/** A whole path (`/a/b`, `~/a`, `C:/a`) as the tail of an address, and read back from one. */
export const outsideRest = (path: string) => path.replace(/^\//, '')
export const outsidePath = (rest: string) => (rest.startsWith('~/') || onDrive(rest) ? rest : `/${rest}`)

/** What a link in a file does: jump within it, leave for the web, open another file, or nothing. */
export type Link =
  | { kind: 'anchor'; id: string }
  | { kind: 'external' }
  | { kind: 'file'; rel: string }
  | { kind: 'inert' }

const WEB = /^(https?|mailto):/i
const SCHEME = /^[a-z][a-z\d+.-]*:/i

/** `href` as written in the file at `fileRel`; a file link outside the root goes nowhere. */
export function resolveLink(fileRel: string, href: string): Link {
  if (href.startsWith('#')) return { kind: 'anchor', id: decode(href.slice(1)) }
  if (WEB.test(href)) return { kind: 'external' }
  if (!href || SCHEME.test(href) || href.startsWith('/')) return { kind: 'inert' }
  const target = decode(href.replace(/[?#].*$/, ''))
  const resolved: string[] = []
  for (const part of [...fileRel.split('/').slice(0, -1), ...target.split('/')]) {
    if (part === '..') {
      // Above the root.
      if (!resolved.pop()) return { kind: 'inert' }
    } else if (part && part !== '.') resolved.push(part)
  }
  return resolved.length ? { kind: 'file', rel: resolved.join('/') } : { kind: 'inert' }
}

/** `s` with its escapes undone; a stray '%' is kept as it is. */
export const decode = (s: string) => {
  try {
    return decodeURIComponent(s)
  } catch (err) {
    // A stray '%' is meant literally.
    if (err instanceof URIError) return s
    throw err
  }
}
