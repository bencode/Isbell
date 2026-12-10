// The paths an agent mentions, made into links that open them where the reply's project is known:
// a file in its tab, a directory in the project's files; elsewhere the words as they are.

import { Fragment, useContext, useMemo } from 'react'
import { Link } from 'react-router'
import { useFilesRoots } from '../../core/worktrees'
import { lineParam } from '../../model/files/lines'
import { linked, type Mention, mentions } from '../../model/files/mentions'
import { projectFilesHref } from '../../utils/hrefs'
import { keyed } from '../../utils/keyed'
import { PathRoot } from './context'

/** Where a path mentioned leads: a file at the lines written after it, if any. */
const mentionHref = (m: Mention) =>
  m.dir
    ? projectFilesHref(m.root, `${m.rel}/`)
    : `${projectFilesHref(m.root, m.rel)}${m.line ? `?line=${lineParam(m.line)}` : ''}`

/** How a reply finds the paths in its words and its links' addresses, and where each leads; null
 * where its project is not known. */
export function useMentions() {
  const root = useContext(PathRoot)
  // Paths may lead into the project's other worktrees too, where they can be opened.
  const { roots } = useFilesRoots(root?.project)
  const known = root !== null
  const cwd = root?.cwd ?? ''
  // The same while the roots and the folder are: a reply's Markdown is made again when it changes.
  return useMemo(
    () =>
      known
        ? {
            find: (text: string) => mentions(text, roots, cwd),
            link: (href: string) => linked(href, roots, cwd),
            href: mentionHref,
          }
        : null,
    [known, roots, cwd],
  )
}

export function MentionText({ text }: { text: string }) {
  const found = useMentions()
  if (!found) return text
  return keyed(found.find(text), p => (typeof p === 'string' ? p : p.text)).map(([key, piece]) =>
    typeof piece === 'string' ? (
      <Fragment key={key}>{piece}</Fragment>
    ) : (
      <Link
        key={key}
        to={found.href(piece)}
        className="text-inherit underline decoration-line-strong decoration-1 underline-offset-[3px] hover:text-accent hover:decoration-current focus-visible:outline-2 focus-visible:outline-accent"
      >
        {piece.text}
      </Link>
    ),
  )
}
