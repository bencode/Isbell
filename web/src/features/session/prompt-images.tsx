// The images sent with a prompt: uploaded files read back from the agent's machine, and a shared
// thumbnail button that opens any chat image in the unified AssetPreview overlay.

import { Paperclip } from 'lucide-react'
import { useMemo, useState } from 'react'
import { AssetPreview } from '../../components/asset-preview'
import { previewLabels, useI18n } from '../../core/i18n'
import { useFile } from '../../core/remote-files'
import { imageType } from '../../model/files/content'
import { nameOf } from '../../model/files/paths'
import { useObjectUrl } from '../../utils/object-url'

/** Clickable chat image thumbnail with legible aspect clamping, opening the shared AssetPreview. */
export function ChatImageThumb({
  src,
  alt = '',
  title,
  onError,
}: {
  src: string
  alt?: string | undefined
  title?: string | undefined
  onError?: (() => void) | undefined
}) {
  const t = useI18n()
  const labels = useMemo(() => previewLabels(t), [t])
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={labels.open}
        className="block cursor-zoom-in overflow-hidden rounded-lg border border-line bg-bg p-0 focus-visible:outline-2 focus-visible:outline-accent"
      >
        <img
          src={src}
          alt={alt}
          title={title}
          onError={onError}
          className="block h-28 w-auto min-w-14 max-w-56 object-cover"
        />
      </button>
      <AssetPreview
        open={open}
        onOpenChange={setOpen}
        labels={labels}
        asset={open ? { kind: 'image', src, alt, title } : null}
      />
    </>
  )
}

export function PromptImages({ mid, paths }: { mid: string; paths: string[] }) {
  return (
    <div className="flex flex-wrap justify-end gap-2">
      {paths.map(path => (
        <UploadedImage key={path} mid={mid} path={path} />
      ))}
    </div>
  )
}

/** A thumbnail opening the shared preview overlay on tap; its name where it cannot be read, such as
 * once the machine's temporary directory is cleared or past the preview's size, or where the
 * browser cannot show it, as with a HEIC photo outside Safari. */
function UploadedImage({ mid, path }: { mid: string; path: string }) {
  const { data, error } = useFile(mid, path)
  const bytes = data?.bytes
  const blob = useMemo(
    () => (bytes ? new Blob([bytes], { type: imageType(path) ?? '' }) : undefined),
    [bytes, path],
  )
  const src = useObjectUrl(blob)
  const [broken, setBroken] = useState(false)
  const name = nameOf(path)
  if (error || (data && !bytes) || broken)
    return (
      <span
        title={path}
        className="inline-flex max-w-64 items-center gap-1.5 rounded-md border border-line bg-bg px-2 py-0.5 text-[12px] text-muted"
      >
        <Paperclip size={12} className="flex-none opacity-60" />
        <span className="min-w-0 truncate">{name}</span>
      </span>
    )
  if (!src) return <span className="block h-28 w-28 rounded-lg bg-raised-2" />
  return <ChatImageThumb src={src} alt={name} title={name} onError={() => setBroken(true)} />
}
