// The small pieces a task is drawn with wherever it shows: its state as a ring, its due day against
// today, who handles it, one thing that happened to it, and the head of its page.

import { RoleAvatar } from '../../components/role-avatar'
import { useI18n } from '../../core/i18n'
import {
  type Activity,
  dueState,
  ended,
  isTaskState,
  localDay,
  ownerLabel,
  periodLabel,
  type Task,
  type TaskState,
  USER,
} from '../../model/goals'
import type { Placed } from '../../model/projects'
import { shortDay } from '../../utils/time'

const TONES: Readonly<Record<TaskState, string>> = {
  backlog: 'text-faint',
  todo: 'text-faint',
  doing: 'text-accent',
  review: 'text-warn',
  done: 'text-ok',
  dropped: 'text-faint',
}

/** A task's state as a ring: dashed, empty, half full, full with a tick or a cross. */
export function StateRing({ state, size = 13 }: { state: TaskState; size?: number }) {
  const t = useI18n()
  const label = t(`goals.${state}`)
  return (
    <svg
      role="img"
      aria-label={label}
      width={size}
      height={size}
      viewBox="0 0 14 14"
      className={`flex-none ${TONES[state]}`}
    >
      <title>{label}</title>
      {state === 'done' || state === 'dropped' ? (
        <>
          <circle cx="7" cy="7" r="6.25" fill="currentColor" />
          <path
            d={state === 'done' ? 'M4.3 7.2l1.8 1.8 3.6-3.8' : 'M4.8 4.8l4.4 4.4M9.2 4.8l-4.4 4.4'}
            fill="none"
            stroke="white"
            strokeWidth="1.5"
          />
        </>
      ) : (
        <>
          <circle
            cx="7"
            cy="7"
            r="5.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeDasharray={state === 'backlog' ? '2 2.2' : undefined}
          />
          {state === 'doing' || state === 'review' ? (
            <path d="M7 1.5 A5.5 5.5 0 0 1 7 12.5 Z" fill="currentColor" />
          ) : null}
        </>
      )}
    </svg>
  )
}

/** A due day: red once past, amber within three days, faint after; `look`, its type. */
export function DueTag({
  due,
  today,
  look = 'font-mono text-[10.5px]',
}: {
  due: string
  today: string
  look?: string
}) {
  const t = useI18n()
  const { kind, days } = dueState(due, today)
  const [text, tone] =
    kind === 'over'
      ? [t('tasks.overdue', { n: -days }), 'font-semibold text-danger']
      : kind === 'soon'
        ? [days === 0 ? t('tasks.today') : periodLabel(t.locale, due), 'font-semibold text-warn']
        : [periodLabel(t.locale, due), 'text-faint']
  return (
    <span title={`${t('tasks.due')} ${due}`} className={`flex-none ${look} ${tone}`}>
      {text}
    </span>
  )
}

/** Who handles a task: the user as an amber "me", a role as its face with the dot of its agent. */
export function OwnerFace({
  owner,
  agent,
  size = 'sm',
}: {
  owner?: string | undefined
  agent?: Placed | undefined
  size?: 'sm' | 'xs'
}) {
  const t = useI18n()
  if (!owner) return null
  if (owner === USER)
    return (
      <span
        className={`inline-flex h-[18px] flex-none items-center rounded bg-ask font-semibold text-warn ring-1 ring-ask-line ring-inset ${size === 'xs' ? 'px-[3px] text-xs' : 'px-1.5 text-[11px]'}`}
      >
        {t('tasks.me')}
      </span>
    )
  return <RoleAvatar name={owner} size={size} {...(agent ? { status: agent.session.status } : {})} />
}

/** One thing that happened to a task, on a line: when, by whom, what. */
export function ActivityLine({ a, now }: { a: Activity; now: number }) {
  const t = useI18n()
  const who = (name: string | undefined) => (name ? ownerLabel(name, t('tasks.you')) : '—')
  const what = () => {
    switch (a.kind) {
      case 'created':
        return t('activity.created')
      case 'state':
        return isTaskState(a.from) && isTaskState(a.to) ? (
          <span className="inline-flex items-center gap-1">
            <StateRing state={a.from} size={11} />→<StateRing state={a.to} size={11} />
          </span>
        ) : (
          `${a.from ?? '—'} → ${a.to ?? '—'}`
        )
      case 'owner':
        return a.to && a.to === a.by
          ? t('activity.claimed')
          : t('activity.owner', { from: who(a.from), to: who(a.to) })
      case 'change': {
        const key = `activity.field.${a.field ?? ''}`
        return t('activity.change', { field: t.has(key) ? t(key) : (a.field ?? '') })
      }
      case 'note':
        return t('activity.note', { text: a.text ?? '' })
    }
  }
  return (
    <div className="flex min-w-0 items-center gap-1.5 text-xs leading-5">
      <span className="flex-none font-mono text-faint">
        {shortDay(t.locale, a.at, now, t('sessions.yesterday'))}
      </span>
      <span className="flex-none text-muted">{who(a.by)}</span>
      <span className="min-w-0 truncate text-text">{what()}</span>
    </div>
  )
}

const BADGE = 'inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 text-[12.5px]'
const STATE_BADGE: Readonly<Record<TaskState, string>> = {
  backlog: 'bg-raised-2 text-muted',
  todo: 'bg-raised-2 text-muted',
  doing: 'bg-accent-soft font-semibold text-accent',
  review: 'bg-ask font-semibold text-warn ring-1 ring-ask-line ring-inset',
  done: 'bg-ok/15 font-semibold text-ok',
  dropped: 'bg-raised-2 text-faint',
}

/** A task's head: its state (waiting on you when in review and yours), its due day unless ended,
 * its priority. */
export function TaskBadges({ task, now }: { task: Task; now: number }) {
  const t = useI18n()
  const dueDay = ended(task.state) ? undefined : task.due
  const due = dueDay ? dueState(dueDay, localDay(now)) : undefined
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className={`${BADGE} ${STATE_BADGE[task.state]}`}>
        <StateRing state={task.state} size={12} />
        {task.state === 'review' && task.owner === USER ? t('task.waitingYou') : t(`goals.${task.state}`)}
      </span>
      {dueDay && due ? (
        <span
          title={dueDay}
          className={`${BADGE} ${due.kind === 'over' ? 'bg-danger/15 font-semibold text-danger' : due.kind === 'soon' ? 'bg-ask font-semibold text-warn' : 'bg-raised-2 text-muted'}`}
        >
          {due.kind === 'over'
            ? t('tasks.overdue', { n: -due.days })
            : due.days === 0
              ? t('task.dueToday')
              : t('task.dueIn', { d: periodLabel(t.locale, dueDay) ?? dueDay, n: due.days })}
        </span>
      ) : null}
      {task.priority ? (
        <span
          className={`${BADGE} font-mono font-semibold ring-1 ring-inset ${task.priority === 'P0' ? 'text-danger ring-danger' : 'text-warn ring-warn'}`}
        >
          {task.priority}
        </span>
      ) : null}
    </div>
  )
}
