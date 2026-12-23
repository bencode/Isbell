// An interactive pan-and-zoom canvas for images and diagrams: the wheel or pinch zooms, a drag
// moves it, double-click toggles fit/detail, and the toolbar fits it or shows it at 1:1.

import Panzoom, { type PanzoomEventDetail, type PanzoomObject } from '@panzoom/panzoom'
import { Minus, Plus, X } from 'lucide-react'
import {
  type MouseEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { IconButton, SMALL_ICON } from '../icon-button'
import { Tip } from '../tip'
import type { AssetPreviewLabels, ZoomSurface } from './index'
import { type Dimensions, MAX_SCALE, MIN_SCALE, type Placement, placement, STEP } from './placement'
import styles from './zoom-canvas.module.scss'

/** Max pointer travel (px) on empty canvas background that still counts as a click to close. */
const BLANK_CLICK_MAX_PX = 4

/** A tool that is a word, beside ones that are icons. */
export function TextTool({
  tip,
  onClick,
  children,
}: {
  tip: string
  onClick: () => void
  children: ReactNode
}) {
  return (
    <Tip label={tip}>
      <button
        type="button"
        aria-label={tip}
        onClick={onClick}
        className="h-6 cursor-pointer rounded-md border-0 bg-transparent px-2 font-mono text-xs text-muted transition-colors duration-75 hover:bg-hover hover:text-text focus-visible:outline-2 focus-visible:outline-accent active:bg-press"
      >
        {children}
      </button>
    </Tip>
  )
}

function show(pz: PanzoomObject, { scale, x, y }: Placement) {
  pz.zoom(scale, { animate: false })
  pz.pan(x, y, { animate: false })
}

type Measured = { src: string; size: Dimensions } | { src: string; broken: true }

function measure(elem: HTMLImageElement): Dimensions | null {
  if (elem.naturalWidth > 0 && elem.naturalHeight > 0) {
    return { width: elem.naturalWidth, height: elem.naturalHeight }
  }
  const box = elem.getBoundingClientRect()
  return box.width > 0 && box.height > 0 ? { width: box.width, height: box.height } : null
}

export function ZoomCanvas({
  src,
  alt = '',
  title,
  size,
  surface = 'canvas',
  allowUpscale = false,
  labels,
  onClose,
}: {
  src: string
  alt?: string | undefined
  title?: string | undefined
  /** Known intrinsic size (e.g. SVG viewBox); when omitted, measured on <img> load. */
  size?: Dimensions | undefined
  surface?: ZoomSurface | undefined
  allowUpscale?: boolean | undefined
  labels: AssetPreviewLabels
  /** Present inside a preview dialog: shows the close button and enables blank-click & key shortcuts. */
  onClose?: (() => void) | undefined
}) {
  const stage = useRef<HTMLDivElement>(null)
  const image = useRef<HTMLImageElement>(null)
  const zoomer = useRef<PanzoomObject>(null)
  const [measured, setMeasured] = useState<Measured>()
  const [scale, setScale] = useState(1)

  const resolved = size ?? (measured?.src === src && 'size' in measured ? measured.size : undefined)
  const broken = !size && measured?.src === src && 'broken' in measured
  const width = resolved?.width
  const height = resolved?.height

  // Cached images may already be complete before onLoad fires.
  useLayoutEffect(() => {
    if (size) return
    const elem = image.current
    if (elem?.complete && elem.naturalWidth > 0 && elem.naturalHeight > 0) {
      setMeasured({ src, size: { width: elem.naturalWidth, height: elem.naturalHeight } })
    }
  }, [src, size])

  useEffect(() => {
    const parent = stage.current
    const elem = image.current
    if (!parent || !elem || !width || !height) return
    const content = { width, height }
    // Fitted from the start: Panzoom moves to its start once it has measured, after anything set here.
    const fit = placement(parent.getBoundingClientRect(), content, 'fit', { allowUpscale })
    setScale(fit.scale)
    const pz = Panzoom(elem, {
      canvas: true,
      minScale: MIN_SCALE,
      maxScale: MAX_SCALE,
      cursor: '',
      startScale: fit.scale,
      startX: fit.x,
      startY: fit.y,
    })
    zoomer.current = pz
    const changed = (e: Event) => setScale((e as CustomEvent<PanzoomEventDetail>).detail.scale)
    elem.addEventListener('panzoomchange', changed)
    parent.addEventListener('wheel', pz.zoomWithWheel)
    return () => {
      parent.removeEventListener('wheel', pz.zoomWithWheel)
      elem.removeEventListener('panzoomchange', changed)
      pz.destroy()
      zoomer.current = null
    }
  }, [width, height, allowUpscale])

  const closeRef = useRef(onClose)
  closeRef.current = onClose
  const closable = Boolean(onClose)

  // Capture-phase blank-stage click detection: Panzoom's default handleStartEvent stops propagation
  // on pointerdown, so capture sees the gesture first without interfering with drag or pinch.
  useEffect(() => {
    const parent = stage.current
    if (!parent || !closable) return
    const active = new Set<number>()
    let candidate: { id: number; x: number; y: number } | null = null
    const onDown = (e: PointerEvent) => {
      active.add(e.pointerId)
      if (active.size === 1 && e.button === 0 && e.target === parent) {
        candidate = { id: e.pointerId, x: e.clientX, y: e.clientY }
      } else {
        candidate = null
      }
    }
    const onUp = (e: PointerEvent) => {
      active.delete(e.pointerId)
      if (
        candidate &&
        candidate.id === e.pointerId &&
        e.target === parent &&
        Math.hypot(e.clientX - candidate.x, e.clientY - candidate.y) <= BLANK_CLICK_MAX_PX
      ) {
        candidate = null
        e.preventDefault()
        closeRef.current?.()
      } else if (candidate?.id === e.pointerId) {
        candidate = null
      }
    }
    const onCancel = (e: PointerEvent) => {
      active.delete(e.pointerId)
      candidate = null
    }
    const onBlur = () => {
      active.clear()
      candidate = null
    }
    parent.addEventListener('pointerdown', onDown, true)
    window.addEventListener('pointerup', onUp, true)
    window.addEventListener('pointercancel', onCancel, true)
    window.addEventListener('blur', onBlur)
    return () => {
      parent.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('pointerup', onUp, true)
      window.removeEventListener('pointercancel', onCancel, true)
      window.removeEventListener('blur', onBlur)
    }
  }, [closable])

  const zoomBy = useCallback((factor: number) => {
    const pz = zoomer.current
    const parent = stage.current
    if (!pz || !parent) return
    const box = parent.getBoundingClientRect()
    pz.zoomToPoint(pz.getScale() * factor, {
      clientX: box.left + box.width / 2,
      clientY: box.top + box.height / 2,
    })
  }, [])

  const resetTo = useCallback(
    (target: number | 'fit') => {
      const pz = zoomer.current
      const parent = stage.current
      if (!pz || !parent || !width || !height) return
      show(pz, placement(parent.getBoundingClientRect(), { width, height }, target, { allowUpscale }))
    },
    [width, height, allowUpscale],
  )

  // Keyboard shortcuts only when hosted as a modal preview (not embedded full-page Mermaid).
  useEffect(() => {
    if (!closable) return
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      if (e.key === '+' || e.key === '=') {
        e.preventDefault()
        zoomBy(STEP)
      } else if (e.key === '-') {
        e.preventDefault()
        zoomBy(1 / STEP)
      } else if (e.key === '0') {
        e.preventDefault()
        resetTo('fit')
      } else if (e.key === '1') {
        e.preventDefault()
        resetTo(1)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [closable, zoomBy, resetTo])

  const onDoubleClick = (e: MouseEvent<HTMLImageElement>) => {
    const pz = zoomer.current
    const parent = stage.current
    if (!pz || !parent || !width || !height) return
    const fit = placement(parent.getBoundingClientRect(), { width, height }, 'fit', { allowUpscale })
    if (Math.abs(pz.getScale() - fit.scale) < 0.01) {
      const target =
        fit.scale < 0.99 ? 1 : fit.scale < MAX_SCALE - 0.01 ? Math.min(MAX_SCALE, fit.scale * 2) : 1
      pz.zoomToPoint(target, { clientX: e.clientX, clientY: e.clientY })
    } else {
      show(pz, fit)
    }
  }

  const divider = <span className="mx-[5px] h-3.5 w-px bg-line" />
  const light = surface === 'light'

  return (
    <div className={`relative min-h-0 flex-1 overflow-hidden ${light ? 'bg-white' : 'bg-bg'}`}>
      <div ref={stage} className={`absolute inset-0 ${broken ? '' : 'cursor-grab active:cursor-grabbing'}`}>
        {broken ? (
          <div className="pointer-events-none flex h-full items-center justify-center p-6 text-sm text-danger">
            {labels.loadFailed}
          </div>
        ) : (
          <img
            ref={image}
            alt={alt}
            src={src}
            width={width}
            height={height}
            referrerPolicy="no-referrer"
            draggable={false}
            onLoad={e => {
              if (size) return
              const got = measure(e.currentTarget)
              setMeasured(got ? { src, size: got } : { src, broken: true })
            }}
            onError={() => {
              if (!size) setMeasured({ src, broken: true })
            }}
            onDoubleClick={onDoubleClick}
            className={`block max-w-none select-none ${light ? '' : styles.checker} ${resolved ? '' : 'opacity-0'}`}
          />
        )}
      </div>
      {!broken || onClose ? (
        <div className="absolute top-[calc(env(safe-area-inset-top)+10px)] right-[calc(env(safe-area-inset-right)+10px)] flex items-center gap-0.5 rounded-lg border border-line bg-raised p-[3px] shadow-[0_2px_10px_rgb(0_0_0/0.14)]">
          {!broken ? (
            <>
              <IconButton label={labels.zoomOut} size="small" onClick={() => zoomBy(1 / STEP)}>
                <Minus {...SMALL_ICON} />
              </IconButton>
              <span className="min-w-[46px] text-center font-mono text-xs text-muted">
                {Math.round(scale * 100)}%
              </span>
              <IconButton label={labels.zoomIn} size="small" onClick={() => zoomBy(STEP)}>
                <Plus {...SMALL_ICON} />
              </IconButton>
              {divider}
              <TextTool tip={labels.fit} onClick={() => resetTo('fit')}>
                {labels.fit}
              </TextTool>
              <TextTool tip={labels.actual} onClick={() => resetTo(1)}>
                1:1
              </TextTool>
              {onClose ? divider : null}
            </>
          ) : null}
          {onClose ? (
            <IconButton label={labels.close} size="small" onClick={onClose}>
              <X {...SMALL_ICON} />
            </IconButton>
          ) : null}
        </div>
      ) : null}
      {title ? (
        <span className="pointer-events-none absolute bottom-[calc(env(safe-area-inset-bottom)+10px)] left-3 max-w-[min(60vw,360px)] truncate rounded border border-line bg-raised/90 px-2 py-0.5 font-mono text-xs text-muted">
          {title}
        </span>
      ) : null}
      {!broken ? (
        <span
          className={`pointer-events-none absolute bottom-[calc(env(safe-area-inset-bottom)+10px)] hidden rounded px-2 py-0.5 text-xs sm:inline ${
            title ? 'right-3' : 'left-3'
          } ${light ? 'bg-white/85 text-[#62687a]' : 'border border-line bg-raised/90 text-muted'}`}
        >
          {labels.hint}
        </span>
      ) : null}
    </div>
  )
}
