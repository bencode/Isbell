import { Separator } from 'react-resizable-panels'

/** The line between two resizable panels: thin, with a wider grip, lit while pointed at, focused or
 * dragged. Arrow keys move it once focused. A disabled one neither moves nor shows. */
export function ResizeHandle({
  label,
  disabled = false,
  onDoubleClick,
}: {
  label: string
  disabled?: boolean
  /** The library puts the column before it back to its first width. */
  onDoubleClick?: () => void
}) {
  return (
    <Separator
      aria-label={label}
      title={label}
      disabled={disabled}
      onDoubleClick={onDoubleClick}
      className={`relative w-px flex-none bg-line outline-none before:absolute before:inset-y-0 before:-right-1 before:-left-1 before:content-[''] data-[separator=active]:bg-accent data-[separator=focus]:bg-accent data-[separator=hover]:bg-accent ${disabled ? 'invisible' : ''}`}
    />
  )
}
