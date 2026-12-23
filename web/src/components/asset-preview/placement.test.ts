import { expect, test } from 'vitest'
import { MARGIN, MAX_SCALE, MIN_SCALE, placement } from './placement'

/** Maps a Panzoom pan coordinate back to the content's rendered top-left corner on the stage. */
const renderedCorner = (pan: number, size: number, scale: number) => size / 2 + scale * (pan - size / 2)

test('fit shrinks large images to fit inside the stage with margin', () => {
  const stage = { width: 1000, height: 800 }
  const content = { width: 2000, height: 1000 }
  const p = placement(stage, content, 'fit')
  expect(p.scale).toBeCloseTo(0.5 * MARGIN)
  const left = renderedCorner(p.x, content.width, p.scale)
  const top = renderedCorner(p.y, content.height, p.scale)
  expect(left).toBeCloseTo((stage.width - content.width * p.scale) / 2)
  expect(top).toBeCloseTo((stage.height - content.height * p.scale) / 2)
})

test('fit does not upscale small raster images by default, but upscales when allowUpscale is true', () => {
  const stage = { width: 1200, height: 800 }
  const small = { width: 200, height: 100 }

  const raster = placement(stage, small, 'fit')
  expect(raster.scale).toBe(1)
  expect(renderedCorner(raster.x, small.width, raster.scale)).toBeCloseTo(500)
  expect(renderedCorner(raster.y, small.height, raster.scale)).toBeCloseTo(350)

  const vector = placement(stage, small, 'fit', { allowUpscale: true })
  expect(vector.scale).toBeCloseTo(6 * MARGIN)
})

test('tall content at 1:1 aligns its top edge to the top of the stage', () => {
  const stage = { width: 1000, height: 600 }
  const tall = { width: 400, height: 2000 }
  const p = placement(stage, tall, 1)
  expect(p.scale).toBe(1)
  expect(renderedCorner(p.x, tall.width, p.scale)).toBeCloseTo(300)
  expect(renderedCorner(p.y, tall.height, p.scale)).toBeCloseTo(0)
})

test('scale is clamped to [MIN_SCALE, MAX_SCALE] and guards non-positive dimensions', () => {
  const stage = { width: 1000, height: 800 }
  const content = { width: 500, height: 400 }
  expect(placement(stage, content, 0.001).scale).toBe(MIN_SCALE)
  expect(placement(stage, content, 99).scale).toBe(MAX_SCALE)

  expect(placement({ width: 0, height: 800 }, content, 'fit')).toEqual({ scale: 1, x: 0, y: 0 })
  expect(placement(stage, { width: 500, height: 0 }, 'fit')).toEqual({ scale: 1, x: 0, y: 0 })
})
