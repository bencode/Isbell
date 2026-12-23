// Unified asset preview overlay: opens an image (and future previewable assets) in a responsive
// dialog over the page with pan, zoom, and Esc / backdrop / blank-area dismissal.

import { Dialog } from '@base-ui/react/dialog'
import type { Dimensions } from './placement'
import { ZoomCanvas } from './zoom-canvas'

export type { Dimensions, FitOptions, Placement } from './placement'
export { placement } from './placement'
export { TextTool, ZoomCanvas } from './zoom-canvas'

export type AssetPreviewLabels = {
  readonly open: string
  readonly zoomIn: string
  readonly zoomOut: string
  readonly fit: string
  readonly actual: string
  readonly close: string
  readonly hint: string
  readonly loadFailed: string
}

export type ZoomSurface = 'light' | 'canvas'

/**
 * Discriminated union of previewable assets.
 * Currently implements `'image'`; future kinds (e.g. `'video' | 'audio' | 'pdf'`) add branches
 * here without changing the dialog shell or existing callers.
 */
export type PreviewAsset = {
  readonly kind: 'image'
  readonly src: string
  readonly alt?: string | undefined
  /** Optional display label (filename / alt) shown subtly in the preview overlay. */
  readonly title?: string | undefined
  /** Known intrinsic size (e.g. Mermaid SVG viewBox); when omitted, measured on <img> load. */
  readonly size?: Dimensions | undefined
  /** Default `'canvas'`; Mermaid passes `'light'` for white-ground SVG diagrams. */
  readonly surface?: ZoomSurface | undefined
  /** Default `false` for raster images; Mermaid passes `true`. */
  readonly allowUpscale?: boolean | undefined
}

export function AssetPreview({
  asset,
  open,
  onOpenChange,
  labels,
}: {
  asset: PreviewAsset | null
  open: boolean
  onOpenChange: (open: boolean) => void
  labels: AssetPreviewLabels
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-40 bg-scrim" />
        <Dialog.Popup
          aria-label={asset?.title || asset?.alt || labels.open}
          className="fixed inset-0 z-50 flex overflow-hidden outline-none sm:inset-6 sm:rounded-xl sm:border sm:border-line-strong sm:shadow-[0_16px_48px_rgb(0_0_0/0.3)]"
        >
          {open && asset ? (
            <ZoomCanvas
              key={asset.src}
              src={asset.src}
              alt={asset.alt}
              title={asset.title}
              size={asset.size}
              surface={asset.surface}
              allowUpscale={asset.allowUpscale}
              labels={labels}
              onClose={() => onOpenChange(false)}
            />
          ) : null}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
