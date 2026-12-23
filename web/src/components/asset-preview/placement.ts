// Pure scale and pan placement for a zoomable canvas: fits content to the stage or places it at
// a chosen scale, centered horizontally and top-aligned when taller than the stage.

export type Dimensions = { readonly width: number; readonly height: number }
export type Placement = { readonly scale: number; readonly x: number; readonly y: number }
export type FitOptions = {
  /** Margin ratio around fitted content (default 0.96). */
  readonly margin?: number
  /** Whether 'fit' may enlarge content above 1:1 (true for vector SVG, false for raster images). */
  readonly allowUpscale?: boolean
}

/** What a fit leaves around the content. */
export const MARGIN = 0.96
/** What a zoom button multiplies the scale by. */
export const STEP = 1.25
export const MIN_SCALE = 0.05
export const MAX_SCALE = 8

/**
 * At `scale`, or fitted, its middle in the stage's middle and its top in view when it is taller.
 * Panzoom scales it about its middle (which its zoom at the pointer counts on), then moves it by
 * the pan in its own units: its corner lands at `c + s(x - c)` for a half size `c`.
 */
export function placement(
  stage: Dimensions,
  content: Dimensions,
  scale: number | 'fit',
  options?: FitOptions,
): Placement {
  if (stage.width <= 0 || stage.height <= 0 || content.width <= 0 || content.height <= 0) {
    return { scale: 1, x: 0, y: 0 }
  }
  const margin = options?.margin ?? MARGIN
  const allowUpscale = options?.allowUpscale ?? false
  const raw =
    scale === 'fit' ? Math.min(stage.width / content.width, stage.height / content.height) * margin : scale
  const wanted = scale === 'fit' && !allowUpscale ? Math.min(1, raw) : raw
  const s = Math.min(MAX_SCALE, Math.max(MIN_SCALE, wanted))
  const corner = (at: number, size: number) => (at - size / 2) / s + size / 2
  return {
    scale: s,
    x: corner((stage.width - content.width * s) / 2, content.width),
    y: corner(Math.max(0, (stage.height - content.height * s) / 2), content.height),
  }
}
