// The rows of a menu an agent has up, as buttons: its question's (asking) and its models'
// (model-panel).

import type { ReactNode } from 'react'

/** `large`: for a finger. */
export function MenuOption({
  number,
  label,
  description,
  selected,
  disabled,
  large,
  aside,
  onClick,
}: {
  /** Where the agent numbers its rows. */
  number?: number
  label: string
  description?: string | undefined
  selected: boolean
  disabled: boolean
  large: boolean
  aside?: ReactNode
  onClick: () => void
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`flex w-full cursor-pointer items-start gap-2.5 rounded-lg border text-left text-text transition-colors duration-75 focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-default disabled:opacity-55 ${
        large
          ? 'min-h-11 px-3 py-2.5 text-[13.5px] leading-snug active:bg-press'
          : 'px-3 py-2 text-[13px] leading-snug hover:bg-hover active:bg-press'
      } ${
        selected
          ? 'border-accent/55 bg-raised shadow-[0_1px_2px_rgb(0_0_0/0.04)]'
          : 'border-line bg-raised/85 hover:border-line-strong'
      }`}
    >
      {number === undefined ? null : (
        <span
          className={`mt-0.5 grid size-5 flex-none place-items-center rounded font-mono text-[11px] font-semibold ${
            selected ? 'bg-accent text-accent-ink' : 'bg-raised-2 text-muted'
          }`}
        >
          {number}
        </span>
      )}
      <OptionText label={label} description={description} />
      {aside}
    </button>
  )
}

export function OptionText({ label, description }: { label: string; description?: string | undefined }) {
  return (
    <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
      {label}
      {description ? <span className="mt-0.5 block text-xs text-muted">{description}</span> : null}
    </span>
  )
}
