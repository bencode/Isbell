// An HTML page, such as a design draft, run on an origin of its own: it cannot reach the page around
// it, its storage, or the space key in it, yet it runs as if a static server held its project. The
// preview origin's worker asks for every file the page loads, and this answers each with `read`, or,
// for a part a player asks for, with `readPart`; the page and its files reach the browser untouched.
// A video or a song is played there the same way (PreviewFrame with `as`).

import { useEffect, useRef, useState } from 'react'
import { type MediaKind, mediaType } from '../../../model/files/content'
import type { ByteRange, PartReader } from '../../../model/files/parts'
import { isMissing } from '../../../model/files/remote'
import { siteOf } from '../../../model/site'
import { CallError } from '../../../model/streams'

/** Where pages run, apart from the app. Empty, as a build given none has it, is none. */
export const PREVIEW_ORIGIN: string =
  import.meta.env.VITE_PREVIEW_ORIGIN ||
  (import.meta.env.DEV ? 'http://localhost:5174' : siteOf(location.hostname).preview)

type Read = (rel: string) => Promise<Blob>

type Props = {
  /** The page, relative to the root that `read` reads under. */
  entry: string
  title: string
  read: Read
  /** Reads the part of a file a player asks for; without it, the whole file is read. */
  readPart?: PartReader | undefined
}

export function HtmlRenderer(props: Props) {
  return <PreviewFrame {...props} />
}

type FrameProps = Props & {
  /** Plays `entry` instead of running it. */
  as?: MediaKind | undefined
  /** The browser could not play `entry`. */
  onUnplayable?: (() => void) | undefined
}

export function PreviewFrame({ entry, title, read, readPart, as, onUnplayable }: FrameProps) {
  // Only this preview's bridge can ask for its files.
  const [token] = useState(() => crypto.randomUUID())
  const frame = useRef<HTMLIFrameElement>(null)

  useEffect(() => {
    const listener = (e: MessageEvent) => {
      const bridge = frame.current?.contentWindow
      if (!bridge || e.source !== bridge || e.origin !== PREVIEW_ORIGIN) return
      if (e.data?.isbell === 'read') void answer(e.data as Ask, bridge, read, readPart)
      else if (e.data?.isbell === 'unplayable') onUnplayable?.()
    }
    addEventListener('message', listener)
    return () => removeEventListener('message', listener)
  }, [read, readPart, onUnplayable])

  // Hidden, as a tab kept while another shows (an Activity), it hears no asks: its players are
  // paused. Shown again, the bridge asks again what went unanswered meanwhile. The frame's window is
  // the same across its loads; before the bridge has loaded, what is told goes nowhere.
  useEffect(() => {
    const bridge = frame.current?.contentWindow
    bridge?.postMessage({ isbell: 'shown' }, PREVIEW_ORIGIN)
    return () => bridge?.postMessage({ isbell: 'hidden' }, PREVIEW_ORIGIN)
  }, [])

  return (
    <iframe
      ref={frame}
      title={title}
      // Its own origin, so same-origin gives it nothing of the app's; never the top navigation.
      sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads"
      allow="fullscreen"
      referrerPolicy="no-referrer"
      src={hostOf(token, entry, as)}
      className={`min-h-0 w-full flex-1 border-0 ${as ? 'bg-black' : 'bg-white'}`}
    />
  )
}

const hostOf = (token: string, entry: string, as: MediaKind | undefined) =>
  `${PREVIEW_ORIGIN}/host.html?t=${token}&open=${encodeURIComponent(entry)}${as ? `&as=${as}` : ''}`

type Ask = { id: number; rel: string; range?: ByteRange }

/** Answers `bridge` asking for a file, or a part of one. */
async function answer({ id, rel, range }: Ask, bridge: Window, read: Read, readPart: PartReader | undefined) {
  const file = await served(
    rel,
    range && readPart ? () => part(readPart, rel, range) : () => whole(read, rel),
  )
  bridge.postMessage({ isbell: 'file', id, ...file }, PREVIEW_ORIGIN, file.bytes ? [file.bytes] : [])
}

type Served = { status: number; type?: string; bytes?: ArrayBuffer; start?: number; total?: number }

const whole = async (read: Read, rel: string): Promise<Served> => {
  const blob = await read(rel)
  return { status: 200, type: blob.type, bytes: await blob.arrayBuffer() }
}

const part = async (readPart: PartReader, rel: string, range: ByteRange): Promise<Served> => {
  const { bytes, start, total } = await readPart(rel, range)
  const type = mediaType(rel)
  return { status: 206, ...(type ? { type } : {}), bytes: bytes.slice().buffer, start, total }
}

/** The file at `rel` as an answer for the worker: what `read` reads, or why there is none. */
async function served(rel: string, read: () => Promise<Served>): Promise<Served> {
  // The browser settles '..' in a URL, but not '..%2F', which the worker decodes into a climb out of
  // the root; and the gateway reads any path it is given.
  if (rel.split('/').includes('..')) return { status: 404 }
  try {
    return await read()
  } catch (err) {
    if (isMissing(err)) return { status: 404 }
    if (err instanceof CallError && err.code === 'too_large') return { status: 413 }
    if (err instanceof CallError && err.code === 'out_of_range') return { status: 416 }
    console.warn('could not read a file for the page', rel, err)
    return { status: 502 }
  }
}
