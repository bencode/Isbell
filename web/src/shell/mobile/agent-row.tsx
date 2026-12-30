// An agent on the phone's Agents tab, as the right column has it in two lines, a finger's size: its
// face with where it stands at its corner, its name and its label, else the task it does, over
// where it runs and the rest (features/session/agent-line). On the right, how long it has stood as it
// does; one that asks stands out and can be answered in its terminal; a lead folds its team. The row
// opens its session. Rows sit in their machine's card, a line between them.

import { SquareTerminal } from 'lucide-react'
import { Link } from 'react-router'
import { RoleAvatar } from '../../components/role-avatar'
import { useI18n } from '../../core/i18n'
import { AgentMeta, AgentTask, type Team, TeamToggle, useAgentLine } from '../../features/session/agent-line'
import { StateTime } from '../../features/session/session-time'
import type { Doing } from '../../model/goals'
import type { Placed } from '../../model/projects'
import { sessionHref } from '../../utils/hrefs'

/** What a working agent works with is read again this often, while shown. */
const TOOLS_EVERY_MS = 5000

type Props = {
  placed: Placed
  role?: string | undefined
  doing?: Doing | undefined
  reportsTo?: string | undefined
  sharedTo?: string[] | undefined
  team?: Team | undefined
  /** Led by the row above it: set in under its lead's face, on the line down from it. */
  led?: boolean
  /** In a squad, on its ground: its lead, or one set in under that. */
  squad?: 'lead' | 'member' | undefined
  /** A line above it, from its face on: every row of a card but its first. */
  rule?: boolean
  now: number
}

export function PhoneAgentRow({
  placed,
  role,
  doing,
  reportsTo,
  sharedTo,
  team,
  led = false,
  squad,
  rule = false,
  now,
}: Props) {
  const t = useI18n()
  const { session } = placed
  const { label } = session
  const line = useAgentLine({ placed, role, sharedTo, now, toolsEvery: TOOLS_EVERY_MS })
  const { status, blocked, name, where } = line
  return (
    <div
      className={`relative flex items-center gap-2.5 active:bg-press ${squad === 'member' ? 'min-h-[50px] py-[5px] pr-1.5 pl-8' : squad ? 'min-h-14 py-2 pr-1.5 pl-2' : `min-h-14 py-2 pr-3 ${led ? 'pl-[42px]' : 'pl-3'}`} ${blocked ? 'bg-ask [--row:var(--ask)]' : ''}`}
    >
      {led ? (
        <span aria-hidden className="absolute top-0 bottom-0 left-[27px] border-l border-line-strong" />
      ) : null}
      {rule ? (
        <span
          aria-hidden
          className={`absolute top-0 right-0 border-t border-line ${led ? 'left-[82px]' : 'left-[52px]'}`}
        />
      ) : null}
      {role ? (
        <RoleAvatar name={role} size={squad === 'member' ? 'list' : 'md'} status={status} />
      ) : (
        <RoleAvatar name={where.agent ?? '·'} status={status} muted />
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-px">
        <div className="flex min-w-0 items-baseline gap-[7px]">
          {/* The whole row opens it. */}
          <Link
            to={sessionHref(session.mid, session.paneId)}
            className={`${blocked || label || doing ? 'max-w-[55%] flex-none' : ''} min-w-0 truncate text-[15px] leading-[21px] no-underline after:absolute after:inset-0 after:content-[''] ${role ? 'font-semibold text-text' : 'font-medium text-muted'}`}
          >
            {name}
          </Link>
          <span className="min-w-0 flex-1 truncate text-[13.5px] text-muted">
            <AgentTask blocked={blocked} label={label} doing={doing} />
          </span>
        </div>
        <div className="flex min-w-0 items-center gap-[7px] overflow-hidden text-[12px] leading-[17px] whitespace-nowrap text-faint">
          {/* For want of room the tool goes first, then the end of the project. */}
          <span className="min-w-0 truncate text-[12.5px] font-[450] text-text">{where.name}</span>
          {where.agent ? <span className="flex-none">{where.agent}</span> : null}
          <AgentMeta line={line} reportsTo={reportsTo} sharedTo={sharedTo} tips={false} />
        </div>
      </div>
      <span className="flex flex-none items-center gap-2">
        <StateTime session={session} now={now} />
        {blocked ? (
          <Link
            to={sessionHref(session.mid, session.paneId, true)}
            className="relative z-[1] inline-flex h-10 items-center gap-[5px] rounded-[10px] border border-ask-line bg-raised px-3.5 text-[14px] font-semibold text-text no-underline active:bg-hover"
          >
            <SquareTerminal size={14} />
            {t('active.answer')}
          </Link>
        ) : null}
        {team ? <TeamToggle team={team} touch /> : null}
      </span>
    </div>
  )
}
