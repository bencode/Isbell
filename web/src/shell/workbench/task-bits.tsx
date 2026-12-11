// The small pieces a task is drawn with wherever it shows: its state as a ring, its due day against
// today, who handles it, and one thing that happened to it.

import { RoleAvatar } from '../../components/role-avatar'
import { useI18n } from '../../core/i18n'
import { type Activity, dueState, ownerLabel, periodLabel, type TaskState, USER } from '../../model/goals'
import type { Placed } from '../../model/projects'
import { shortDay } from '../../utils/time'

const isState = (v: string | undefined): v is TaskState =>
  v === 'backlog' || v === 'todo' || v === 'doing' || v === 'review' || v === 'done' || v === 'dropped'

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

/** A due day: red once past, amber within three days, faint after. */
export function DueTag({ due, today }: { due: string; today: string }) {
  const t = useI18n()
  const { kind, days } = dueState(due, today)
  const [text, tone] =
    kind === 'over'
      ? [t('tasks.overdue', { n: -days }), 'font-semibold text-danger']
      : kind === 'soon'
        ? [days === 0 ? t('tasks.today') : periodLabel(t.locale, due), 'font-semibold text-warn']
        : [periodLabel(t.locale, due), 'text-faint']
  return (
    <span title={`${t('tasks.due')} ${due}`} className={`flex-none font-mono text-[10.5px] ${tone}`}>
      {text}
    </span>
  )
}

/** Who handles a task: the user as an amber "me", a role as its face with the dot of its agent. */
export function OwnerFace({ owner, agent }: { owner?: string | undefined; agent?: Placed | undefined }) {
  const t = useI18n()
  if (!owner) return null
  if (owner === USER)
    return (
      <span className="inline-flex h-[18px] flex-none items-center rounded bg-ask px-1.5 text-[11px] font-semibold text-warn ring-1 ring-ask-line ring-inset">
        {t('tasks.me')}
      </span>
    )
  return <RoleAvatar name={owner} size="sm" {...(agent ? { status: agent.session.status } : {})} />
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
        return isState(a.from) && isState(a.to) ? (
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
    <div className="flex min-w-0 items-center gap-1.5 text-[11.5px] leading-5">
      <span className="flex-none font-mono text-[10.5px] text-faint">
        {shortDay(t.locale, a.at, now, t('sessions.yesterday'))}
      </span>
      <span className="flex-none text-muted">{who(a.by)}</span>
      <span className="min-w-0 truncate text-text">{what()}</span>
    </div>
  )
}
