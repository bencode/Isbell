// The paths an agent mentions, made into links that open them where the reply's project is known: a
// file or a directory in its tab; elsewhere the words as they are. Those that are links only where
// the machine has the file are words until it says so.

import { Fragment, useContext, useEffect, useMemo } from 'react'
import { Link } from 'react-router'
import { askFiles, holds, useFilesHeld } from '../../core/files-held'
import { useSpace, useSpaceView } from '../../core/space'
import { useFilesRoots } from '../../core/worktrees'
import { lineParam } from '../../model/files/lines'
import { decide, linked, type Mention, mentions, type Perhaps, type Piece } from '../../model/files/mentions'
import { machineOf } from '../../model/space'
import { outsideHref, projectFilesHref } from '../../utils/hrefs'
import { keyed } from '../../utils/keyed'
import { PathRoot } from './context'

/** Where a path mentioned in `project` leads: a file at the lines written after it, if any. */
function mentionHref(project: string, m: Mention) {
  const file = 'path' in m ? outsideHref(project, m.path) : projectFilesHref(m.root, m.rel)
  return `${file}${m.line ? `?line=${lineParam(m.line)}` : ''}`
}

const isPerhaps = (piece: Piece): piece is Perhaps => typeof piece === 'object' && 'places' in piece

/** How a reply finds the paths in its words and its links' addresses, and where each leads; null
 * where its project is not known. */
export function useMentions() {
  const root = useContext(PathRoot)
  // Paths may lead into the project's other worktrees too, where they can be opened.
  const { roots } = useFilesRoots(root?.project)
  const { call } = useSpace()
  const { machines } = useSpaceView()
  const known = root !== null
  const cwd = root?.cwd ?? ''
  const { key = '', mid = '' } = root?.project ?? {}
  // A machine offline, or one whose agents are shared with the user, is not asked for its files.
  const machine = machineOf(machines, mid)
  const able = !!machine?.online && machine.state.caps.methods.includes('isbell.file.list')
  // The same while the roots and the folder are: a reply's Markdown is made again when it changes.
  return useMemo(() => {
    if (!known) return null
    const settled = (p: Perhaps) => (able ? decide(p, at => holds(mid, at)) : false)
    // A file outside the project is read only from a machine that gives its files.
    const opens = (m: Mention) => able || !('path' in m)
    const ask = (p: Perhaps) =>
      able ? Promise.all(p.places.map(({ dir }) => askFiles(call, mid, dir))) : Promise.resolve([])
    return {
      find: (text: string) =>
        mentions(text, roots, cwd).map(piece =>
          typeof piece === 'string' || isPerhaps(piece) || opens(piece) ? piece : piece.text,
        ),
      link: (href: string) => {
        const at = linked(href, roots, cwd)
        return at && opens(at) ? at : undefined
      },
      href: (m: Mention) => mentionHref(key, m),
      settled,
      ask,
      /** Asks the machine, and gives what `p` leads to, if anything. */
      settle: async (p: Perhaps) => {
        await ask(p)
        return settled(p) || undefined
      },
    }
  }, [known, roots, cwd, call, mid, key, able])
}

/** `text` cut into its words and the paths in it, those the machine is asked for among them once it
 * has the file. */
export function useFound(text: string): (string | Mention)[] {
  const found = useMentions()
  useFilesHeld()
  const pieces = useMemo(() => found?.find(text) ?? [text], [found, text])
  useEffect(() => {
    for (const piece of pieces) if (isPerhaps(piece)) void found?.ask(piece)
  }, [found, pieces])
  return pieces.map(piece => (isPerhaps(piece) ? found?.settled(piece) || piece.text : piece))
}

export function MentionText({ text }: { text: string }) {
  const found = useMentions()
  const pieces = useFound(text)
  if (!found) return text
  return keyed(pieces, p => (typeof p === 'string' ? p : p.text)).map(([key, piece]) =>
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
