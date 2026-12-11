// The paths an agent mentions in what it says, found in the text so they can be opened. A word is a
// path only when it reads unmistakably as one, and only one leading into the project, or another of
// its worktrees, counts; whether the file is there is left to opening it. A link's address is
// already meant as one: any path in it that leads into them counts.

import { LINE, type Lines, linesAfter } from './lines'
import { decode, fromFileUrl, isAbsPath, onDrive, resolveLink, toWire } from './paths'
import { type FilesRoot, rootHolding } from './worktrees'

/** `root`: the key of the root the path leads into; `rel`, where it leads in it; `line`, the lines
 * written after it, if any. */
export type Mention = { text: string; root: string; rel: string; dir: boolean; line?: Lines }
export type Piece = string | Mention

// What words are cut at, the separators kept: spaces, quotes, brackets and the punctuation around a
// path in English or Chinese.
const SEPARATOR = /([\s"'`()[\]{}<>,;，。；：、（）「」《》“”‘’]+)/
const TRAILING = /[.:!?]+$/
// A path is often written up against other words, with no space between. Before it: a label and its
// colon (one before digits is a line's, before '//' an address's), then Chinese. After it: Chinese,
// once its name has an extension.
const LABEL = /^[^/]*:(?!\d|\/\/)/
const CHINESE = /^\P{ASCII}+/u
const TAIL = /\P{ASCII}[^/.]*$/u
const EXTENSION = /\.[A-Za-z][A-Za-z\d]{0,7}$/
// A word without a '/' is a file only with an extension that is plainly one.
const KNOWN =
  /^[\w.-]*\w\.(?:tsx?|jsx?|mjs|cjs|json|mdx?|py|rs|go|java|kt|swift|c|h|cpp|hpp|cs|rb|php|sh|zsh|toml|ya?ml|lock|css|scss|html|sql|txt|csv|vue|svelte|png|jpe?g|gif|webp|avif|svg)$/
// Files known by a name with no extension.
const NAMED =
  /^(?:Dockerfile|Containerfile|Makefile|GNUmakefile|Justfile|Rakefile|Gemfile|Procfile|Brewfile|Vagrantfile|Jenkinsfile|LICENSE|CODEOWNERS)$/
// Library names such as Node.js read as files otherwise.
const LIBRARY = /^[A-Z][a-z]+\.js$/
// A Windows drive, which reads as a label but starts a path: `C:/x`, `C:\x`.
const DRIVE_LABEL = /(?:^|[^A-Za-z])[A-Za-z]:$/

/** `text` cut into plain runs and the paths in it that lead into one of `roots`, as read from `cwd`. */
export function mentions(text: string, roots: FilesRoot[], cwd: string): Piece[] {
  return text
    .split(SEPARATOR)
    .flatMap(word => inWord(word, roots, cwd) ?? [word])
    .reduce<Piece[]>((acc, piece) => {
      const last = acc.at(-1)
      if (typeof piece === 'string' && typeof last === 'string') acc[acc.length - 1] = last + piece
      else if (piece !== '') acc.push(piece)
      return acc
    }, [])
}

/** The path in `word` and the words around it, where there is one, read in steps: the punctuation
 * that ends it, Chinese after the name, a label before it, then Chinese before it. Chinese before a
 * '/' may be a directory's name: it is kept unless what follows is an absolute path into a root. */
function inWord(word: string, roots: FilesRoot[], cwd: string): Piece[] | undefined {
  const trailing = TRAILING.exec(word)?.[0] ?? ''
  const rest = word.slice(0, word.length - trailing.length)
  const tail = TAIL.exec(rest)
  const after = tail && EXTENSION.test(rest.slice(0, tail.index).replace(LINE, '')) ? tail[0] : ''
  const body = rest.slice(0, rest.length - after.length)
  const found = LABEL.exec(body)?.[0] ?? ''
  const drive = onDrive(cwd) && DRIVE_LABEL.test(found) && /^[\\/]/.test(body.slice(found.length))
  const label = drive ? found.slice(0, -2) : found
  const chinese = CHINESE.exec(body.slice(label.length))?.[0] ?? ''
  const leads = !chinese
    ? [label]
    : body.startsWith('/', label.length + chinese.length)
      ? [label + chinese, label]
      : [label + chinese]
  for (const lead of leads) {
    const at = mentionOf(body.slice(lead.length), roots, cwd)
    if (at) return [lead, at, after + trailing]
  }
  return undefined
}

function mentionOf(text: string, roots: FilesRoot[], cwd: string): Mention | undefined {
  const path = written(text.replace(LINE, ''), cwd)
  if (!looksLikePath(path)) return undefined
  const dir = path.endsWith('/')
  const at = resolve(path.replace(/\/+$/, ''), roots, cwd)
  return at?.rel ? { text, root: at.root.key, rel: at.rel, dir, ...withLine(text) } : undefined
}

/** Where a link's address leads, written as a path or a `file:` URL, when it leads into one of
 * `roots`. Unlike a path in words, it needs no extension: one with none may be a directory, which
 * opening it tells. */
export function linked(href: string, roots: FilesRoot[], cwd: string): Mention | undefined {
  const address = written(fromFileUrl(href), cwd)
  const bare = address.replace(LINE, '').replace(/[?#].*$/, '')
  if (!bare || (!isAbsPath(bare) && /^[a-z][a-z\d+.-]*:/i.test(bare))) return undefined
  // An address is written with its spaces and its Chinese escaped; a relative one is read so anyway.
  const path = isAbsPath(bare) || bare.startsWith('~/') ? decode(bare) : bare
  const at = resolve(path.replace(/\/+$/, ''), roots, cwd)
  return at?.rel
    ? { text: href, root: at.root.key, rel: at.rel, dir: bare.endsWith('/'), ...withLine(address) }
    : undefined
}

/** `path` as the web reads it: on a Windows machine an agent may write it with '\'. */
const written = (path: string, cwd: string) => (onDrive(cwd) ? toWire(path).replaceAll('\\', '/') : path)

/** The lines written at the end of `text`, as a mention's own, where there are any. */
function withLine(text: string): { line?: Lines } {
  const line = linesAfter(text)
  return line ? { line } : {}
}

function looksLikePath(path: string) {
  if (!path || path.includes('://')) return false
  if (!path.includes('/')) return (KNOWN.test(path) && !LIBRARY.test(path)) || NAMED.test(path)
  const name = path.slice(path.lastIndexOf('/') + 1)
  return (
    EXTENSION.test(name) || NAMED.test(name) || path.endsWith('/') || /^(?:\.{1,2}|~|[A-Z]:)?\//.test(path)
  )
}

/** The root `path` leads into and where in it, or undefined when it leads outside them all. */
function resolve(path: string, roots: FilesRoot[], cwd: string) {
  if (isAbsPath(path)) return rootHolding(roots, path)
  if (path.startsWith('~/')) return rootHolding(roots, path, r => r.display)
  // From outside the roots, a relative path cannot be told to lead into one; nor above its own.
  const from = rootHolding(roots, cwd)
  if (!from) return undefined
  const link = resolveLink(from.rel ? `${from.rel}/_` : '_', path)
  return link.kind === 'file' ? { root: from.root, rel: link.rel } : undefined
}
