// An agent as a round face: the first character of its role's name, or of what it is called, on one
// of five hues the name always gets, with the dot of where it stands at its corner.

import type { AgentStatus } from '../../model/state'
import { StatusDot } from '../status-dot'

// Written out whole, for Tailwind to find them.
const HUES = [
  'bg-hue-0 text-hue-0-ink',
  'bg-hue-1 text-hue-1-ink',
  'bg-hue-2 text-hue-2-ink',
  'bg-hue-3 text-hue-3-ink',
  'bg-hue-4 text-hue-4-ink',
]

/** The hue `name` always gets, as classes: its ground and its ink. */
const hueOf = (name: string) =>
  HUES[[...name].reduce((sum, c) => sum + (c.codePointAt(0) ?? 0), 0) % HUES.length]

const SIZES = {
  md: 'size-[30px] text-[13px]',
  list: 'size-6 text-[11.5px]',
  sm: 'size-[22px] text-[11px]',
  xs: 'size-[18px] text-[10.5px]',
}

/** Where its dot sits: on the smaller ones, out past its letter, on the smallest smaller too. */
const DOTS = {
  md: '-right-px -bottom-px p-[2px]',
  list: '-right-1 -bottom-[3px] p-[1.5px]',
  sm: '-right-[3px] -bottom-[2px] p-px [&>span]:size-1.5',
  xs: '-right-[3px] -bottom-[2px] p-px [&>span]:size-1.5',
}

/** Only seen: its name is in words beside it. Its dot's ring is the ground it lies on: `--row`, where a
 * row has one of its own, else a card's. A greyed one is `--face`, where its list has one. */
export function RoleAvatar({
  name,
  status,
  size = 'md',
  muted = false,
}: {
  name: string
  status?: AgentStatus
  size?: keyof typeof SIZES
  /** Greyed, for what is not a role: an agent with none, by its kind. */
  muted?: boolean
}) {
  return (
    <span
      aria-hidden
      className={`relative grid flex-none place-items-center rounded-full font-bold ${SIZES[size]} ${muted ? 'bg-[var(--face,var(--raised-2))] text-muted' : hueOf(name)}`}
    >
      {[...name.trim()][0]?.toUpperCase() ?? '·'}
      {status ? (
        <span
          className={`absolute grid place-items-center rounded-full ${DOTS[size]} bg-[var(--row,var(--raised))]`}
        >
          <StatusDot status={status} />
        </span>
      ) : null}
    </span>
  )
}
