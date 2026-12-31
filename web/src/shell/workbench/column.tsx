// What the columns of lists are drawn with alike: the count of what asks for you, the line of tools under
// a column's title, the buttons on it, and the heading over a part of its list. Text starts 14px in, and
// a row's text 48px in, past its mark, whose middle is at 26px.

import { ChevronDown, ChevronRight } from 'lucide-react'
import type { ReactNode } from 'react'
import { useI18n } from '../../core/i18n'

/** How many ask for you; nothing while none do. */
export function Count({ n, className = '' }: { n: number; className?: string }) {
  if (!n) return null
  return (
    <span
      className={`pointer-events-none h-[15px] min-w-[15px] flex-none rounded-full bg-warn px-[3px] text-center font-mono text-[9.5px] leading-[15px] font-bold text-raised ${className}`}
    >
      {n}
    </span>
  )
}

/** In a rail, a machine is its dot between two of these, named on pointing. */
export const RULE = <span className="h-px w-2.5 flex-none bg-line-strong" />

/** The tools of a column, over its list, which scrolls under them. */
export function ColumnTools({ children }: { children: ReactNode }) {
  return (
    <div className="@container flex-none border-b border-line">
      <div className="flex h-[35px] items-center gap-0.5 overflow-hidden px-1.5">{children}</div>
    </div>
  )
}

/** A button that reads as a link, in a line of its own. */
export const TEXT_BUTTON =
  'cursor-pointer rounded-[3px] border-0 bg-transparent p-0 text-xs leading-5 text-accent hover:underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent'

type Tool = {
  on: boolean
  onClick: () => void
  count: number
  /** Its name, where what it shows may leave it out. */
  label?: string
  children: ReactNode
}

/** Picks what the column shows, and says how many that is. */
export function ToolButton({ on, onClick, count, label, children }: Tool) {
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={label && `${label} ${count}`}
      title={label}
      onClick={onClick}
      className={`inline-flex h-6 flex-none cursor-pointer items-center gap-1.5 rounded-md border-0 px-2 @max-[250px]:px-1 text-xs whitespace-nowrap transition-colors duration-75 hover:text-text focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent ${on ? 'bg-selected font-medium text-text' : 'bg-transparent text-muted hover:bg-hover'}`}
    >
      {children}
      <span className={`font-normal ${on ? 'text-muted' : 'text-faint'}`}>{count}</span>
    </button>
  )
}

/** How high a part's heading is, in pixels: what one that stays covers of the list's top. */
export const HEADING = 30

type Heading = {
  label: ReactNode
  count?: number
  /** How many in the part ask, said while it is folded. */
  asking?: number
  /** `warn` for what waits on the user. */
  tone?: 'muted' | 'warn' | undefined
  /** It stays at the top of the list over its part, and over what a row has on it. */
  sticky?: boolean
  /** Folds the part away; one without it is always open. */
  fold?: { open: boolean; onToggle: () => void } | undefined
}

/** The heading over a part of a column's list. */
export function GroupHeading({ label, count, asking = 0, tone = 'muted', sticky = false, fold }: Heading) {
  const t = useI18n()
  const look = `flex w-full min-w-0 flex-none items-center gap-[7px] px-3.5 text-xs font-semibold ${tone === 'warn' ? 'text-warn' : 'text-muted'} ${sticky ? 'sticky top-0 z-[2]' : ''}`
  const inner = (
    <>
      <span className="min-w-0 truncate">{label}</span>
      {count === undefined ? null : (
        <span className="flex-none font-mono font-normal text-faint">{count}</span>
      )}
      {fold && !fold.open && asking ? (
        <span className="flex-none text-warn">{t('active.asking', { n: asking })}</span>
      ) : null}
    </>
  )
  if (!fold)
    return (
      <h3 className={`${look} m-0 bg-bg`} style={{ height: HEADING }}>
        {inner}
      </h3>
    )
  const Chevron = fold.open ? ChevronDown : ChevronRight
  return (
    <button
      type="button"
      aria-expanded={fold.open}
      onClick={fold.onToggle}
      style={{ height: HEADING }}
      className={`${look} cursor-pointer border-0 bg-bg text-left hover:bg-(--row-hover) hover:text-text hover:[--faint:var(--muted)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent`}
    >
      {inner}
      <Chevron aria-hidden size={12} className="ml-auto flex-none text-faint" />
    </button>
  )
}
