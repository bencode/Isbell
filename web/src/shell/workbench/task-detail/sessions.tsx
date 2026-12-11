// The sessions that worked on a task: one an agent still runs is looked at in peek; one ended opens
// in a closed-session tab of the project it ran in; one in none of them only reads.

import { Link, type To } from 'react-router'
import { RoleAvatar } from '../../../components/role-avatar'
import { StatusDot } from '../../../components/status-dot'
import { useRunningSession } from '../../../core/books'
import { useI18n } from '../../../core/i18n'
import { useProjects } from '../../../core/space'
import { AGENT_NAMES } from '../../../features/session/session-row'
import { projectHolding } from '../../../model/files/worktrees'
import type { TaskSession } from '../../../model/goals'
import type { Placed } from '../../../model/projects'
import { closedTabId, withTab } from '../../../model/tabs'
import { projectHref } from '../../../utils/hrefs'
import { shortDay } from '../../../utils/time'

/** Where a session in a task's `sessions` opens: live in peek, or ended in a closed-session tab. */
export type SessionLink = { live?: Placed; to?: To }

/** Finds where a task's session opens, by its machine. */
export function useSessionLink(): (mid: string, s: TaskSession) => SessionLink {
  const running = useRunningSession()
  const projects = useProjects()
  return (mid, s) => {
    const live = running(mid, s.agent, s.id)
    if (live) return { live }
    const at = projectHolding(projects, mid, s.dir)
    if (!at) return {}
    return {
      to: { pathname: projectHref(at.project.key), search: withTab('', closedTabId(mid, s.agent, s.id)) },
    }
  }
}

const UNDER = 'underline decoration-line-strong decoration-dotted underline-offset-[3px]'

/** `sessions`, one a line, the role's face first where `faces`. */
export function SessionList({
  mid,
  sessions,
  now,
  faces = false,
  onPeek,
  onNavigate,
}: {
  mid: string
  sessions: TaskSession[]
  now: number
  faces?: boolean
  onPeek: (placed: Placed) => void
  /** Told when a closed session's tab is opened, as a popover closes then. */
  onNavigate?: () => void
}) {
  const t = useI18n()
  const linkOf = useSessionLink()
  return (
    <div className="flex flex-col gap-1">
      {sessions.map(s => {
        const link = linkOf(mid, s)
        const text = [
          s.role,
          AGENT_NAMES[s.agent] ?? s.agent,
          shortDay(t.locale, s.at, now, t('sessions.yesterday')),
        ]
          .filter(Boolean)
          .join(' · ')
        const face = faces ? (
          <RoleAvatar
            name={s.role ?? AGENT_NAMES[s.agent] ?? s.agent}
            size="sm"
            muted={!s.role}
            {...(link.live ? { status: link.live.session.status } : {})}
          />
        ) : null
        const key = `${s.agent}:${s.id}:${s.at}`
        if (link.live) {
          const live = link.live
          return (
            <button
              key={key}
              type="button"
              onClick={() => onPeek(live)}
              className={`inline-flex cursor-pointer items-center gap-1.5 border-0 bg-transparent p-0 text-left text-xs text-text hover:text-accent focus-visible:outline-2 focus-visible:outline-accent ${faces ? '' : UNDER}`}
            >
              {face ?? <StatusDot status={live.session.status} />}
              <span className="min-w-0 truncate">{text}</span>
              {faces ? (
                <span className="ml-auto flex-none text-[11px] text-ok">{t('task.running')}</span>
              ) : null}
            </button>
          )
        }
        if (link.to) {
          return (
            <Link
              key={key}
              to={link.to}
              onClick={onNavigate}
              title={t('messages.ended')}
              className={`inline-flex min-w-0 items-center gap-1.5 text-xs text-muted hover:text-accent focus-visible:outline-2 focus-visible:outline-accent ${faces ? 'no-underline' : UNDER}`}
            >
              {face}
              <span className="min-w-0 truncate">{text}</span>
            </Link>
          )
        }
        return (
          <span key={key} className="inline-flex min-w-0 items-center gap-1.5 text-xs text-faint">
            {face}
            <span className="min-w-0 truncate">{text}</span>
          </span>
        )
      })}
    </div>
  )
}
