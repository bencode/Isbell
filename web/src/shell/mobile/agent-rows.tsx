// The parts of an agent on the phone's Agents tab, and its rows: a role on one line, as a team's
// member under its lead's card or standing by in its fold; a role no agent runs, with an empty ring
// for a face, opening the session that took it last, where it can be resumed; an agent with no role,
// by its title over where it runs. How each stands is on its right, not on its face.

import { Link } from 'react-router'
import { RoleAvatar } from '../../components/role-avatar'
import { useI18n } from '../../core/i18n'
import { useProjects } from '../../core/space'
import { StateTime } from '../../features/session/session-time'
import { useCardNote } from '../../features/session/use-agent-note'
import { projectHolding } from '../../model/files/worktrees'
import type { Doing } from '../../model/goals'
import { type Placed, placedWhere } from '../../model/projects'
import type { Away } from '../../model/roles'
import { endedHref, sessionHref } from '../../utils/hrefs'

/** A running agent, with the name of the role it took and what that role does, if it took one. */
export type Named = { placed: Placed; role?: string | undefined; doing?: Doing | undefined }
/** A role no agent runs, with what it does. */
export type Gone = { away: Away; doing?: Doing | undefined }
export type Entry = Named | Gone

/** Its role's name, or what it is about. */
export function useNameOf({ placed: { session }, role }: Named) {
  const { topic } = useCardNote(session)
  return role ?? session.title ?? topic ?? session.name
}

/** Where a role no agent runs opens: the session that took it last, in the project it ran in. */
export function useLastHref({ machine, last }: Away): string | undefined {
  const projects = useProjects()
  const at = last && projectHolding(projects, machine, last.dir)
  return last && at ? endedHref(at.project.key, last.agent, last.id) : undefined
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

/** The mark of a role no agent runs, in a face's place, as big as the face. */
export function AwayFace({ size }: { size: 'md' | 'sm' }) {
  return (
    <span
      aria-hidden
      className={`grid flex-none place-items-center ${size === 'md' ? 'size-[30px]' : 'size-[22px]'}`}
    >
      <span className="size-2.5 rounded-full shadow-[inset_0_0_0_1.5px_var(--faint)]" />
    </span>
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

export function GoneRow({ gone, look }: { gone: Gone } & Look) {
  const t = useI18n()
  const href = useLastHref(gone.away)
  const body = (
    <>
      <AwayFace size="sm" />
      <span className="min-w-0 truncate text-[13.5px] font-medium text-faint">{gone.away.role.name}</span>
      <span className="min-w-0 flex-1 truncate text-[12.5px] text-muted">
        {gone.doing ? <TaskText doing={gone.doing} /> : null}
      </span>
    </>
  )
  return href ? (
    <Link to={href} className={`${ROW} ${look}`}>
      {body}
    </Link>
  ) : (
    <span title={t('active.awayNoRecord')} className={`${ROW} ${look}`}>
      {body}
    </span>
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
