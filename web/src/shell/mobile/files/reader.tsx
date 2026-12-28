// A file read on a phone, the whole page being the file and scrolling as one: a document, source, a
// picture, a video or a song played; or, for one that cannot be shown, what it is.

import { Check, Ellipsis } from 'lucide-react'
import {
  type ComponentType,
  lazy,
  Suspense,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router'
import { DropdownMenu, type MenuItem } from '../../../components/menu'
import type { CodeRendererHandle } from '../../../components/renderers/code'
import { HtmlRenderer } from '../../../components/renderers/html'
import { DEFAULT_APPEARANCE } from '../../../components/renderers/markdown/appearance'
import { MediaRenderer } from '../../../components/renderers/media'
import { errorText, useI18n } from '../../../core/i18n'
import { toggleWrapOnPhone, useLocal } from '../../../core/prefs'
import { useFile } from '../../../core/remote-files'
import { useSpace } from '../../../core/space'
import { SourceView } from '../../../features/files/code-file'
import { DirTree } from '../../../features/files/dir-tree'
import { Reading, ScrollScope, useTabScroll } from '../../../features/files/file-page'
import { useDiagramLabels, useMarkdownParts } from '../../../features/files/markdown-parts'
import { assetReader, onlyOf } from '../../../model/files/assets'
import {
  decodeText,
  type FileKind,
  formatSize,
  imageType,
  kindOf,
  type MediaKind,
  mediaKind,
} from '../../../model/files/content'
import { type Lines, linesFrom } from '../../../model/files/lines'
import { PART_MAX, type PartReader, partReader } from '../../../model/files/parts'
import { dirOf, join, nameOf } from '../../../model/files/paths'
import { PREVIEW_MAX, type Range, read } from '../../../model/files/remote'
import type { FilesRoot } from '../../../model/files/worktrees'
import type { Project } from '../../../model/projects'
import { CallError } from '../../../model/streams'
import { outsideHref, projectFilesHref } from '../../../utils/hrefs'
import { useObjectUrl } from '../../../utils/object-url'
import { BackButton, BarTitle, PhoneBar, TAP } from '../bar'
import { PhoneShare } from './share-sheet'

const MarkdownRenderer = lazy(() =>
  import('../../../components/renderers/markdown').then(m => ({ default: m.MarkdownRenderer })),
)
const MermaidRenderer = lazy(() =>
  import('../../../components/renderers/mermaid').then(m => ({ default: m.MermaidRenderer })),
)

/** What is under the bar, for the views that need a height of their own to scroll or draw in. */
const BELOW_BAR = 'h-[calc(100dvh-52px-env(safe-area-inset-top))]'
const APPEARANCE = { ...DEFAULT_APPEARANCE, fontSize: 16 }
const NO_OUTLINE = { open: false, onOpenChange: () => {}, onState: () => {} }

/** `outside`: whether the file is outside every project: its directory shown whole, no sharing, and a
 * page given nothing but itself. */
type Props = { project: Project; root: FilesRoot; rel: string; outside?: boolean }

export function FileReader(props: Props) {
  const [round, setRound] = useState(0)
  // From the top, not from wherever the page before it was.
  useLayoutEffect(() => {
    window.scrollTo(0, 0)
  }, [])
  // A new round reads the file again.
  return <Read key={round} {...props} again={() => setRound(r => r + 1)} />
}

function Read({ project, root, rel, outside = false, again }: Props & { again: () => void }) {
  const t = useI18n()
  const { openStream } = useSpace()
  const { mid } = project
  const { key } = root
  const { wrapOnPhone } = useLocal().layout
  const media = mediaKind(rel)
  // A file played is read as it plays: here, only its size.
  const { data, error } = useFile(mid, join(root.path, rel), media ? 0 : PREVIEW_MAX)
  const type = imageType(rel)
  const text = useMemo(() => (data?.bytes && !type ? decodeText(data.bytes) : null), [data, type])
  const kind = kindOf(rel)
  const alone = outside && kind === 'html'
  const asset = useMemo(() => {
    const readFile = (under: string) => read(openStream, mid, join(root.path, under), PREVIEW_MAX)
    return assetReader(alone ? onlyOf(rel, readFile) : readFile)
  }, [openStream, mid, root.path, rel, alone])
  const part = useMemo(() => {
    const readPart = (under: string, range: Range) =>
      read(openStream, mid, join(root.path, under), PART_MAX, range)
    return partReader(alone ? onlyOf(rel, readPart) : readPart)
  }, [openStream, mid, root.path, rel, alone])
  const hrefOf = useCallback(
    (to: string) => (outside ? outsideHref(project.key, join(root.path, to)) : projectFilesHref(key, to)),
    [outside, project.key, root.path, key],
  )
  const lines = linesFrom(new URLSearchParams(useLocation().search).get('line'))
  const name = nameOf(rel)
  const where = outside
    ? root.display || '/'
    : [dirOf(rel).replace(/\/$/, ''), root.own ? project.name : root.branch].filter(Boolean).join(' · ')

  const copyPath = () =>
    navigator.clipboard
      .writeText(`${root.display}/${rel}`)
      .catch((err: unknown) => console.error('could not copy the path', err))
  const items: MenuItem[] = [
    { label: t('files.copyPath'), onClick: copyPath },
    { label: t('files.reload'), onClick: again },
    ...(text !== null && kind === 'text'
      ? [
          {
            label: (
              <span className="flex items-center gap-2">
                {t('files.wrap')}
                {wrapOnPhone ? <Check size={15} /> : null}
              </span>
            ),
            onClick: toggleWrapOnPhone,
          },
        ]
      : []),
  ]
  const View = VIEWS[kind]
  const navigate = useNavigate()
  const isDir = error instanceof CallError && error.code === 'not_a_file'
  // A project's folder shows in its tree; one outside, which has none, by itself.
  if (isDir && !outside) return <Navigate to={projectFilesHref(key, `${rel}/`)} replace />

  return (
    <div className="flex min-h-dvh flex-col">
      <PhoneBar>
        <BackButton />
        <BarTitle title={name} where={where} />
        {outside ? null : <PhoneShare mid={mid} root={root} rel={rel} name={name} />}
        <DropdownMenu
          trigger={
            <button type="button" aria-label={t('mobile.more')} className={TAP}>
              <Ellipsis size={20} />
            </button>
          }
          items={items}
        />
      </PhoneBar>
      <main className="min-w-0 flex-1">
        {/* The views ask for a scroll to keep; here the page scrolls, so they have none. Each file
            has its own, so that the lines one is opened at are gone to. */}
        <ScrollScope value={`phone-file:${key}/${rel}`}>
          {isDir ? (
            // Its rows a finger's size.
            <div className="px-2 pt-1.5 pb-4 [&_button]:h-11 [&_button]:text-[15px]">
              <DirTree
                mid={mid}
                root={join(root.path, rel)}
                current=""
                onSelect={at => navigate(hrefOf(`${rel}/${at}`))}
              />
            </div>
          ) : error ? (
            <p className="m-6 text-danger">{errorText(t, error)}</p>
          ) : !data ? (
            <Reading />
          ) : media ? (
            <Played name={name} rel={rel} kind={media} asset={asset} part={part} />
          ) : type && data.bytes ? (
            <Picture name={name} bytes={data.bytes} type={type} size={data.size} />
          ) : text !== null ? (
            <View
              name={name}
              text={text}
              rel={rel}
              hrefOf={hrefOf}
              asset={asset}
              part={part}
              wrap={wrapOnPhone}
              lines={lines}
            />
          ) : (
            <div className={`${BELOW_BAR} flex flex-col items-center justify-center gap-1 px-6 text-center`}>
              <b className="max-w-full truncate text-[15px] font-medium">{name}</b>
              <span className="font-mono text-[12px] text-faint">{formatSize(data.size)}</span>
              <p className="m-0 mt-2 text-[13.5px] text-muted">{t('mobile.noPreview')}</p>
            </div>
          )}
        </ScrollScope>
      </main>
    </div>
  )
}

type ViewProps = {
  name: string
  text: string
  rel: string
  hrefOf: (rel: string) => string
  asset: (rel: string) => Promise<Blob>
  part: PartReader
  wrap: boolean
  lines: Lines | undefined
}

function Markdown({ text, rel, hrefOf, asset }: ViewProps) {
  const parts = useMarkdownParts(rel, hrefOf, asset)
  const scroll = useTabScroll()
  return (
    // A heading jumped to stops clear of the bar that stays over the page.
    <div className="[&_:is(h1,h2,h3,h4,h5,h6)]:scroll-mt-[calc(60px+env(safe-area-inset-top))]">
      <Suspense fallback={<Reading />}>
        <MarkdownRenderer
          text={text}
          appearance={APPEARANCE}
          outline={NO_OUTLINE}
          scroll={scroll}
          {...parts}
        />
      </Suspense>
    </div>
  )
}

function Source({ name, text, wrap, lines }: ViewProps) {
  const source = useRef<CodeRendererHandle>(null)
  return <SourceView ref={source} text={text} name={name} wrap={wrap} lines={lines} />
}

function Diagram({ text }: ViewProps) {
  const labels = useDiagramLabels()
  return (
    <div className={`${BELOW_BAR} flex flex-col`}>
      <Suspense fallback={<Reading />}>
        <MermaidRenderer source={text} labels={labels} />
      </Suspense>
    </div>
  )
}

function Page({ name, rel, asset, part }: ViewProps) {
  return (
    <div className={`${BELOW_BAR} flex flex-col`}>
      <HtmlRenderer entry={rel} title={name} read={asset} readPart={part} />
    </div>
  )
}

/** A video or a song, played under the bar; or why it cannot be. */
function Played({
  name,
  rel,
  kind,
  asset,
  part,
}: Pick<ViewProps, 'name' | 'rel' | 'asset' | 'part'> & { kind: MediaKind }) {
  const t = useI18n()
  return (
    <div className={`${BELOW_BAR} flex flex-col`}>
      <MediaRenderer
        entry={rel}
        title={name}
        kind={kind}
        read={asset}
        readPart={part}
        fallback={why => (
          <p className="m-auto px-6 text-center text-[13.5px] text-muted">
            {typeof why === 'object'
              ? errorText(t, why.error)
              : t(why === 'old' ? 'mobile.mediaOld' : 'mobile.unplayable')}
          </p>
        )}
      />
    </div>
  )
}

const VIEWS: Record<FileKind, ComponentType<ViewProps>> = {
  markdown: Markdown,
  html: Page,
  mermaid: Diagram,
  text: Source,
}

function Picture({
  name,
  bytes,
  type,
  size,
}: {
  name: string
  bytes: Uint8Array<ArrayBuffer>
  type: string
  size: number
}) {
  const blob = useMemo(() => new Blob([bytes], { type }), [bytes, type])
  const src = useObjectUrl(blob)
  const [shape, setShape] = useState<string>()
  return (
    <div className="flex min-h-[calc(100dvh-52px-env(safe-area-inset-top))] flex-col justify-center gap-2.5 p-3">
      {src ? (
        <img
          src={src}
          alt={name}
          onLoad={e => setShape(`${e.currentTarget.naturalWidth}×${e.currentTarget.naturalHeight}`)}
          className="block h-auto w-full rounded-lg border border-line bg-raised"
        />
      ) : null}
      <small className="text-center font-mono text-[11.5px] text-faint">
        {[shape, formatSize(size)].filter(Boolean).join(' · ')}
      </small>
    </div>
  )
}
