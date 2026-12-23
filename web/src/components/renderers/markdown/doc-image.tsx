// An image in a document: from the web as it is, read for it by the caller, or a placeholder for
// one it cannot show (and while it is being read).

import { useEffect, useState } from 'react'
import { useObjectUrl } from '../../../utils/object-url'
import { AssetPreview, type AssetPreviewLabels } from '../../asset-preview'

/** How one image in a document shows: from the web, read by the caller, or as a placeholder. */
export type MarkdownImage =
  | { kind: 'url'; url: string }
  | { kind: 'load'; load: () => Promise<Blob> }
  | { kind: 'none' }

type Props = {
  image: MarkdownImage
  alt: string
  placeholder: string
  preview?: AssetPreviewLabels | undefined
  insideLink?: boolean | undefined
}

export function DocImage({ image, alt, placeholder, preview, insideLink }: Props) {
  const load = image.kind === 'load' ? image.load : undefined
  const [blob, setBlob] = useState<Blob>()
  const [broken, setBroken] = useState(false)
  const [open, setOpen] = useState(false)
  const read = useObjectUrl(blob)
  useEffect(() => {
    if (!load) return
    let live = true
    load().then(
      got => live && setBlob(got),
      (err: unknown) => {
        console.warn('could not read an image in the document', err)
        if (live) setBroken(true)
      },
    )
    return () => {
      live = false
    }
  }, [load])
  const src = image.kind === 'url' ? image.url : read
  if (broken || !src) return <span className="text-faint">{placeholder}</span>
  if (!preview || insideLink) {
    return (
      <img src={src} alt={alt} referrerPolicy="no-referrer" loading="lazy" onError={() => setBroken(true)} />
    )
  }
  return (
    <>
      <button
        type="button"
        aria-label={preview.open}
        onClick={() => setOpen(true)}
        className="inline-block max-w-full cursor-zoom-in border-0 bg-transparent p-0 align-bottom focus-visible:outline-2 focus-visible:outline-accent"
      >
        <img
          src={src}
          alt={alt}
          referrerPolicy="no-referrer"
          loading="lazy"
          onError={() => setBroken(true)}
          className="my-0 block"
        />
      </button>
      <AssetPreview
        open={open}
        onOpenChange={setOpen}
        labels={preview}
        asset={open ? { kind: 'image', src, alt, title: alt || undefined } : null}
      />
    </>
  )
}
