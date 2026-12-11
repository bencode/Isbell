// The parts of an agent on the phone's Agents tab, and its rows: a role on one line, as a team's
// member under its lead's card or standing by in its fold; an agent with no role, by its title over
// where it runs. How each stands is on its right, not on its face.

import { Link } from 'react-router'
import { RoleAvatar } from '../../components/role-avatar'
import { useI18n } from '../../core/i18n'
import { StateTime } from '../../features/session/session-time'
import { useSessionTitle } from '../../features/session/use-agent-note'
import type { Doing } from '../../model/goals'
import { type Placed, placedWhere } from '../../model/projects'
import { sessionHref } from '../../utils/hrefs'

/** A running agent, with the name of the role it took and what that role does, if it took one. */
export type Named = { placed: Placed; role?: string | undefined; doing?: Doing | undefined }

/** Its role's name, or what it is called without one. */
export function useNameOf({ placed: { session }, role }: Named) {
  const title = useSessionTitle(session, !role)
  return role ?? title
}

export function TaskText({ doing: { task, more } }: { doing: Doing }) {
  return (
    <>
      <span className="mr-1 font-mono text-[11.5px] text-faint">T{task.id}</span>
      {task.title}
      {more ? <span className="ml-1 font-mono text-[11.5px] text-faint">+{more}</span> : null}
    </>
  )
}

/** Its height, padding and press, where it is. */
type Look = { look: string }

const ROW = 'flex min-w-0 items-center gap-2 no-underline'
/** A row in a fold, under the fold's line. */
export const IN_FOLD = 'h-11 rounded-lg px-2 active:bg-hover'

export function RoleRow({ member, now, look }: { member: Named; now: number } & Look) {
  const t = useI18n()
  const { session } = member.placed
  const name = useNameOf(member)
  const blocked = session.status === 'blocked'
  return (
    <Link to={sessionHref(session.mid, session.paneId)} className={`${ROW} ${look} text-text`}>
      <RoleAvatar name={name} size="sm" />
      <span className="min-w-0 truncate text-[13.5px] font-semibold">{name}</span>
      <span className={`min-w-0 flex-1 truncate text-[12.5px] ${blocked ? 'text-warn' : 'text-muted'}`}>
        {blocked ? t('active.waits') : member.doing ? <TaskText doing={member.doing} /> : null}
      </span>
      <StateTime session={session} now={now} />
    </Link>
  )
}

export function LooseRow({ placed, now }: { placed: Placed; now: number }) {
  const { session } = placed
  const name = useNameOf({ placed })
  return (
    <Link
      to={sessionHref(session.mid, session.paneId)}
      className={`${ROW} min-h-11 rounded-lg px-2 py-1.5 text-text active:bg-hover`}
    >
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-[13.5px]">{name}</span>
        <span className="truncate text-[11.5px] text-faint">{placedWhere(placed)}</span>
      </span>
      <StateTime session={session} now={now} />
    </Link>
  )
}
