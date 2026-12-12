// An agent on the phone's Agents tab, as the right column has it in two lines, a finger's size: its
// face with where it stands at its corner, its name and the task it does, over where it runs and the
// rest (features/session/agent-line). On the right, how long it has stood as it does; one that asks
// stands out and can be answered in its terminal; a lead folds its team. The row opens its session.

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
  now: number
}

export function PhoneAgentRow({ placed, role, doing, reportsTo, sharedTo, team, now }: Props) {
  const t = useI18n()
  const { session } = placed
  const line = useAgentLine({ placed, role, doing, sharedTo, now, toolsEvery: TOOLS_EVERY_MS })
  const { status, blocked, name, where } = line
  return (
    <div
      className={`relative flex min-h-14 items-center gap-2.5 rounded-[10px] px-2.5 py-1.5 active:bg-press ${blocked ? 'bg-ask shadow-[inset_0_0_0_1px_var(--ask-line)]' : ''}`}
    >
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
            className={`${blocked || doing ? 'max-w-[55%] flex-none' : ''} min-w-0 truncate text-[15px] leading-[21px] text-text no-underline after:absolute after:inset-0 after:rounded-[10px] after:content-[''] ${role ? 'font-semibold' : 'font-medium'}`}
          >
            {name}
          </Link>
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
            className="relative z-[1] inline-flex h-8 items-center gap-[5px] rounded-lg border border-ask-line bg-raised px-3 text-[13.5px] font-semibold text-text no-underline active:bg-hover"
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
