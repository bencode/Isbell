// An agent in the right column, in two lines: its face with where it stands at its corner, its name
// (its role, else its title) and the task it does, over its project, its agent, the role it reports to
// unless a line from its lead shows it, the tool it runs while it works, its scheduled message and its
// shares. One led is set in, on a line down from its lead's face, which with the lead's fold says who
// leads. On the right, how long it has stood as it does; one that asks stands out and can be answered
// in its terminal; a lead folds its team. The one looked at, and the tab on screen, stand out, the one
// looked at with a bar. Opening it looks at it.

import { SquareTerminal } from 'lucide-react'
import { RoleAvatar } from '../../components/role-avatar'
import { useI18n } from '../../core/i18n'
import { AgentMeta, AgentTask, type Team, TeamToggle, useAgentLine } from '../../features/session/agent-line'
import { StateTime } from '../../features/session/session-time'
import type { Doing } from '../../model/goals'
import type { Placed } from '../../model/projects'
import { commandHeld } from '../../utils/command-key'

type Props = {
  placed: Placed
  /** The role it took. */
  role?: string | undefined
  /** What the role does, by the tasks it follows. */
  doing?: Doing | undefined
  /** The role it reports to, unless a line down from its lead shows it. */
  reportsTo?: string | undefined
  /** The notes of the shares it is in. */
  sharedTo?: string[] | undefined
  now: number
  /** How often what it works with is read again while it works and shows; when not given, only as
   * its status changes. */
  toolsEvery?: number | undefined
  /** The fold of the team it leads. */
  team?: Team | undefined
  /** Led by the one above: the line from its lead's face goes on past it, or ends at it. */
  led?: 'middle' | 'last' | undefined
  /** In a squad, on its ground: its lead, or one set in under that. */
  squad?: 'lead' | 'member' | undefined
  /** What finds its row in the list. */
  anchor?: string
  /** It is the one looked at. */
  peeking: boolean
  /** It is the tab on screen. */
  current?: boolean
  /** Opens it in its terminal, or else as it was last viewed; in a tab, with ⌘ held (Ctrl elsewhere). */
  onOpen: (terminal: boolean | undefined, tab: boolean) => void
}

// The ground of a row, which its dot's ring takes on too. On any but the plain one, what is faint is
// a step darker, to stay readable; and a greyed face (`--face`) stands off each.
const PLAIN =
  '[--face:var(--face-plain)] [--row:var(--bg)] hover:[--face:var(--face-hover)] hover:[--row:var(--row-hover)] hover:[--faint:var(--muted)]'
const PICKED = '[--face:var(--bg)] [--row:var(--row-selected)] [--faint:var(--muted)]'
const ASKING =
  '[--face:var(--face-plain)] [--row:var(--ask)] hover:[--row:var(--ask-hover)] [--faint:var(--muted)]'
const BAR =
  "before:absolute before:inset-y-[7px] before:left-0 before:w-0.5 before:bg-accent before:content-['']"

export function AgentRow({
  placed,
  role,
  doing,
  reportsTo,
  sharedTo,
  now,
  toolsEvery,
  team,
  led,
  squad,
  anchor,
  peeking,
  current,
  onOpen,
}: Props) {
  const t = useI18n()
  const { session } = placed
  const { label } = session
  const line = useAgentLine({ placed, role, sharedTo, now, toolsEvery })
  const { status, blocked, name, where } = line
  const ground = blocked ? ASKING : peeking || current ? PICKED : PLAIN
  return (
    <div
      data-agent={anchor}
      className={`relative flex h-11 flex-none items-center gap-2.5 bg-(--row) transition-colors duration-75 ${squad ? `pr-2 ${squad === 'lead' ? 'pl-2' : 'pl-8'}` : `pr-3.5 ${led ? 'pl-[38px]' : 'pl-3.5'}`} ${ground} ${peeking ? BAR : ''}`}
    >
      {led ? (
        <span
          aria-hidden
          className={`absolute top-0 left-[26px] border-l border-line ${led === 'last' ? 'bottom-1/2' : 'bottom-0'}`}
        />
      ) : null}
      {role ? (
        <RoleAvatar name={role} size={squad === 'member' ? 'sm' : 'list'} status={status} />
      ) : (
        <RoleAvatar name={where.agent ?? '·'} size="list" status={status} muted />
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex min-w-0 items-baseline gap-1.5 text-[13px] leading-[19px]">
          {/* The whole row opens it. */}
          <button
            type="button"
            title={label ? `${label}\n${where.title}` : where.title}
            onClick={e => onOpen(undefined, commandHeld(e))}
            className={`${blocked || label || doing ? 'max-w-[60%]' : ''} min-w-0 cursor-pointer truncate border-0 bg-transparent p-0 text-left text-text outline-none after:absolute after:inset-0 focus-visible:after:z-[1] focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-accent ${role ? 'font-semibold' : 'font-medium'}`}
          >
            {name}
          </button>
          <span className="min-w-0 flex-1 truncate text-[12.5px] text-muted">
            <AgentTask blocked={blocked} label={label} doing={doing} />
          </span>
        </div>
        <div className="flex min-w-0 items-baseline gap-1.5 overflow-hidden text-xs leading-[17px] whitespace-nowrap text-faint">
          {/* For want of room the tool goes first, then the end of the project. */}
          <span className="min-w-0 truncate text-[12.5px] font-[450] text-text">{where.name}</span>
          {where.agent ? <span className="flex-none">{where.agent}</span> : null}
          <AgentMeta line={line} reportsTo={reportsTo} sharedTo={sharedTo} />
        </div>
      </div>
      <span className="flex flex-none items-center gap-1.5">
        {team ? <TeamToggle team={team} /> : null}
        {blocked ? (
          <button
            type="button"
            aria-label={t('active.answer')}
            title={t('active.answer')}
            onClick={e => onOpen(true, commandHeld(e))}
            className="relative z-[1] inline-flex h-[22px] cursor-pointer items-center gap-1 rounded-[5px] border border-ask-line bg-raised px-2 text-[11.5px] text-text hover:border-warn focus-visible:outline-2 focus-visible:outline-accent"
          >
            <SquareTerminal size={11} />
            <span className="@max-[340px]:hidden">{t('active.answer')}</span>
          </button>
        ) : null}
        <StateTime session={session} now={now} marks={false} />
      </span>
    </div>
  )
}
