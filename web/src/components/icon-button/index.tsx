import type { ComponentProps } from 'react'
import { type Side, Tip } from '../tip'

/** What every icon on a control takes, so strokes are the same at any size. */
export const ICON = { size: 16, strokeWidth: 1.5, absoluteStrokeWidth: true }
export const SMALL_ICON = { ...ICON, size: 14 }

type Props = ComponentProps<'button'> & {
  /** Named for screen readers, and in a tooltip, by this. */
  label: string
  side?: Side
  /** Smaller, where the usual size would crowd it: a row's (`small`), a tab's (`tiny`). */
  size?: 'normal' | 'small' | 'tiny'
}

const SIZE = { normal: 'size-7', small: 'size-6', tiny: 'size-5' }

/** Its look, for anything else that is only an icon, such as a link. It names no ground at rest: that
 * would win over the one a caller gives. */
export const iconButtonClass = (size: keyof typeof SIZE = 'normal', extra = '') =>
  `inline-grid flex-none ${SIZE[size]} cursor-pointer place-items-center rounded-md border-0 p-0 text-muted transition-colors duration-75 hover:bg-hover hover:text-text focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent active:bg-press disabled:cursor-default disabled:bg-transparent disabled:opacity-55 ${extra}`

/** A control that is only an icon: bare at rest, ink under it when pointed at or pressed. */
export function IconButton({ label, side = 'bottom', size = 'normal', className = '', ...props }: Props) {
  return (
    <Tip label={label} side={side}>
      <button type="button" aria-label={label} className={iconButtonClass(size, className)} {...props} />
    </Tip>
  )
}
