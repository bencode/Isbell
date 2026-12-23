// One file read, and read again as its tab shows again, shown in place by the view for its kind (a
// video or a song played, an image as one, else text by its kind); or, when it is none of them or too
// large to show, what it is and a way to download it. The files a document shows beside itself are
// read for it as it asks, and a file played, part by part.

import { type ComponentType, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { errorText, useI18n } from '../../core/i18n'
import { useFreshFile } from '../../core/remote-files'
import { useSpace } from '../../core/space'
import { assetReader, onlyOf } from '../../model/files/assets'
import {
  decodeText,
  type FileKind,
  formatSize,
  imageType,
  kindOf,
  mediaKind,
} from '../../model/files/content'
import type { Lines } from '../../model/files/lines'
import { PART_MAX, partReader } from '../../model/files/parts'
import { dirOf, join, nameOf } from '../../model/files/paths'
import { type FileRead, PREVIEW_MAX, type Range, read } from '../../model/files/remote'
import type { FilesRoot } from '../../model/files/worktrees'
import { CallError } from '../../model/streams'
import { CodeFile } from './code-file'
import { FilePage, type FileShell, type FileViewProps, Notice, Reading } from './file-page'
import { HtmlFile } from './html-file'
import { ImageFile } from './image-file'
import { MarkdownFile } from './markdown-file'
import { MediaFile } from './media-file'
import { MermaidFile } from './mermaid-file'

const VIEWS: Record<FileKind, ComponentType<FileViewProps>> = {
  markdown: MarkdownFile,
  html: HtmlFile,
  mermaid: MermaidFile,
  text: CodeFile,
}

/** `root`: the directory `rel` is under, the project's own or another of its worktrees. */
type Props = {
  mid: string
  root: FilesRoot
  rel: string
  hrefOf: (rel: string) => string
  /** Where a file opens alone in a tab of its own, where it can. */
  apartOf?: (rel: string) => string
  /** Where a directory opened as a file, as a link with no extension may, is shown, where it can be. */
  folderOf?: (rel: string) => string
  /** The lines it is opened at, if any. */
  lines?: Lines | undefined
  /** Whether the file bar offers link sharing (true for project files; false for skill docs). */
  shareable?: boolean
  /** Whether it is outside every project: its directory shown whole, no sharing, and a page given
   * nothing but itself. */
  outside?: boolean
}

export function Preview({
  mid,
  root,
  rel,
  hrefOf,
  apartOf,
  folderOf,
  lines,
  shareable = true,
  outside = false,
}: Props) {
  const t = useI18n()
  const { openStream } = useSpace()
  const path = join(root.path, rel)
  const media = mediaKind(rel)
  // A file played is read as it plays: here, only its size and time.
  const { data, error, again, reading } = useFreshFile(mid, path, media ? 0 : PREVIEW_MAX)
  const type = imageType(rel)
  const text = useMemo(() => (data?.bytes && !type ? decodeText(data.bytes) : null), [data, type])
  const alone = outside && kindOf(rel) === 'html'
  // Afresh for each version of the file, which answers for itself as it was read.
  const asset = useMemo(() => {
    const readFile = (under: string) =>
      under === rel && data
        ? Promise.resolve(data)
        : read(openStream, mid, join(root.path, under), PREVIEW_MAX)
    return assetReader(alone ? onlyOf(rel, readFile) : readFile)
  }, [openStream, mid, root.path, rel, data, alone])
  const part = useMemo(() => {
    const readPart = (under: string, range: Range) =>
      read(openStream, mid, join(root.path, under), PART_MAX, range)
    return partReader(alone ? onlyOf(rel, readPart) : readPart)
  }, [openStream, mid, root.path, rel, alone])
  const [saveError, setSaveError] = useState<string>()

  const download = async () => {
    setSaveError(undefined)
    try {
      save(nameOf(rel), await read(openStream, mid, path, Number.POSITIVE_INFINITY))
    } catch (err) {
      setSaveError(errorText(t, err))
    }
  }
  const shell: FileShell = {
    name: nameOf(rel),
    dir: outside ? `${root.display}/` : dirOf(rel),
    where: `${root.display}/${rel}`,
    file: data,
    again,
    reading,
    download,
    // A read again that failed leaves the file shown, and says why above it.
    error: saveError ?? (data && error ? errorText(t, error) : undefined),
    ...(shareable && !outside ? { share: { mid, root, rel } } : {}),
  }
  if (media && data) return <MediaFile shell={shell} rel={rel} kind={media} asset={asset} part={part} />
  if (type && data?.bytes) return <ImageFile shell={shell} bytes={data.bytes} type={type} />
  if (text !== null) {
    const View = VIEWS[kindOf(rel)]
    return (
      <View
        shell={shell}
        text={text}
        rel={rel}
        hrefOf={hrefOf}
        asset={asset}
        part={part}
        apartHref={apartOf?.(rel)}
        lines={lines}
      />
    )
  }
  return (
    <FilePage shell={shell}>
      {folderOf && error instanceof CallError && error.code === 'not_a_file' ? (
        <div className="m-6 flex flex-col items-start gap-2">
          <p className="m-0 text-muted">{t('files.isDir')}</p>
          <Link to={folderOf(rel)} className="text-accent hover:underline">
            {t('files.showDir')}
          </Link>
        </div>
      ) : error ? (
        <p className="m-6 text-danger">{errorText(t, error)}</p>
      ) : !data ? (
        <Reading />
      ) : !data.bytes ? (
        <Notice text={t('files.tooLarge', { limit: formatSize(PREVIEW_MAX) })} onDownload={download} />
      ) : (
        <Notice text={t('files.binary')} onDownload={download} />
      )}
    </FilePage>
  )
}

function save(name: string, file: FileRead) {
  const url = URL.createObjectURL(new Blob([file.bytes ?? new Uint8Array()]))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  // After the click has handed the file to the browser.
  setTimeout(() => URL.revokeObjectURL(url))
}
