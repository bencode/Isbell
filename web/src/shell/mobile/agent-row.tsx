// An agent on the phone's Agents tab, as the right column has it in two lines, a finger's size: its
// face with where it stands at its corner, its name (a lead marked so) and the task it does, over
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
  /** It leads others, who show under it. */
  lead?: boolean
  /** Led by the row above it: set in under its lead's face, on the line down from it. */
  led?: boolean
  /** A line above it, from its face on: every row of a card but its first. */
  rule?: boolean
  now: number
}

/** That a role leads others: beside its name, here and where a role is picked. */
export function LeadBadge() {
  const t = useI18n()
  return (
    <span className="flex-none self-center rounded-[5px] bg-accent-soft px-[5px] text-[10px] leading-4 font-semibold tracking-wide text-accent uppercase">
      {t('mobile.lead')}
    </span>
  )
}

export function PhoneAgentRow({
  placed,
  role,
  doing,
  reportsTo,
  sharedTo,
  team,
  lead = false,
  led = false,
  rule = false,
  now,
}: Props) {
  const t = useI18n()
  const { session } = placed
  const line = useAgentLine({ placed, role, doing, sharedTo, now, toolsEvery: TOOLS_EVERY_MS })
  const { status, blocked, name, where } = line
  return (
    <div
      className={`relative flex min-h-14 items-center gap-2.5 py-2 pr-3 active:bg-press ${led ? 'pl-[42px]' : 'pl-3'} ${blocked ? 'bg-ask' : ''}`}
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
        <RoleAvatar name={role} status={status} />
      ) : (
        <RoleAvatar name={where.agent ?? '·'} status={status} muted />
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-px">
        <div className="flex min-w-0 items-baseline gap-[7px]">
          {/* The whole row opens it. */}
          <Link
            to={sessionHref(session.mid, session.paneId)}
            className={`${blocked || doing ? 'max-w-[55%] flex-none' : ''} min-w-0 truncate text-[15px] leading-[21px] no-underline after:absolute after:inset-0 after:content-[''] ${role ? 'font-semibold text-text' : 'font-medium text-muted'}`}
          >
            {name}
          </Link>
          {lead ? <LeadBadge /> : null}
          <span className="min-w-0 flex-1 truncate text-[13.5px] text-muted">
            <AgentTask blocked={blocked} doing={doing} />
          </span>
        </div>
        <div className="flex min-w-0 items-center gap-[7px] overflow-hidden text-[12px] leading-[17px] whitespace-nowrap text-faint">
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
