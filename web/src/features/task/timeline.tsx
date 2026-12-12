// What happened to a task, the latest first, in days: a state and an owner change made together
// show on one line, a note in full. The latest seven show; the rest, or the notes only, on asking.

import { MessageSquare, Pencil, Plus, UserRound } from 'lucide-react'
import { type ComponentType, type ReactNode, useState } from 'react'
import { Link, type To } from 'react-router'
import { useI18n } from '../../core/i18n'
import {
  type Activity,
  isTaskState,
  ownerLabel,
  periodLabel,
  type TaskDetail,
  type TaskSession,
} from '../../model/goals'
import { byDay, type Entry, mergeActivity } from '../../model/task-pane'
import { StateRing } from './task-bits'

const SHOWN = 7
const DAY_MS = 86_400_000
/** Fields short enough to show what they were and became. */
const SHORT = new Set(['title', 'due', 'priority', 'goal', 'project', 'link'])

/** Where a session a task names opens: a page, or something done in place. */
export type SessionAction = { to: To } | { onClick: () => void }

/** The part of a page a timeline is drawn in. */
export type TimelineFrame = ComponentType<{
  title: string
  n?: number | undefined
  right?: ReactNode
  children: ReactNode
}>

export function Timeline({
  detail,
  now,
  sessionAction,
  Frame,
}: {
  detail: TaskDetail
  now: number
  /** Where an entry's session opens; none where it cannot. */
  sessionAction: (s: TaskSession) => SessionAction | undefined
  Frame: TimelineFrame
}) {
  const t = useI18n()
  const [notesOnly, setNotesOnly] = useState(false)
  const [all, setAll] = useState(false)
  if (!detail.activity.length) return null

  const merged = mergeActivity(detail.activity)
  // Counted from the oldest, an entry keeps its number as new ones come on top.
  const number = new Map(merged.map((entry, i) => [entry, merged.length - i]))
  const picked = notesOnly ? merged.filter(e => e.items.some(a => a.kind === 'note')) : merged
  const shown = notesOnly || all ? picked : picked.slice(0, SHOWN)
  const who = (name: string | undefined) => (name ? ownerLabel(name, t('tasks.you')) : '—')
  const today = new Date(now).setHours(0, 0, 0, 0)
  const yesterday = new Date(today - DAY_MS / 2).setHours(0, 0, 0, 0)
  const dayLabel = (day: number) =>
    day === today
      ? t('tasks.today')
      : day === yesterday
        ? t('task.yesterday')
        : new Date(day).toLocaleDateString(t.locale, {
            ...(new Date(day).getFullYear() === new Date(now).getFullYear() ? {} : { year: 'numeric' }),
            month: 'long',
            day: 'numeric',
          })
  const clock = (ms: number) =>
    new Date(ms).toLocaleTimeString(t.locale, { hour: '2-digit', minute: '2-digit' })

  const stateName = (v: string | undefined) => (isTaskState(v) ? t(`goals.${v}`) : (v ?? '—'))
  const part = (a: Activity, i: number): ReactNode => {
    switch (a.kind) {
      case 'created':
        return t('activity.created')
      case 'state':
        return (
          <span key={i} className="inline-flex items-center gap-1">
            {isTaskState(a.from) ? <StateRing state={a.from} size={11} /> : null}
            {stateName(a.from)} →{isTaskState(a.to) ? <StateRing state={a.to} size={11} /> : null}
            {stateName(a.to)}
          </span>
        )
      case 'owner':
        return a.to && a.to === a.by
          ? t('activity.claimed')
          : t('activity.owner', { from: who(a.from), to: who(a.to) })
      case 'change': {
        const key = `activity.field.${a.field ?? ''}`
        const field = t.has(key) ? t(key) : (a.field ?? '')
        if (!SHORT.has(a.field ?? '')) return t('activity.change', { field })
        const shown = (v: string | undefined) =>
          v === undefined ? '—' : a.field === 'due' ? (periodLabel(t.locale, v) ?? v) : v
        return (
          <span key={i}>
            {field} {a.from !== undefined ? <s className="text-faint">{shown(a.from)}</s> : '—'} →{' '}
            {shown(a.to)}
          </span>
        )
      }
      case 'note':
        return null
    }
  }
  const icon = (entry: Entry) => {
    const state = [...entry.items].reverse().find(a => a.kind === 'state')
    if (state && isTaskState(state.to)) return <StateRing state={state.to} size={14} />
    const kind = entry.items[0]?.kind
    const Icon =
      kind === 'note' ? MessageSquare : kind === 'owner' ? UserRound : kind === 'change' ? Pencil : Plus
    return <Icon size={13} className="text-faint" aria-hidden />
  }
  const sessionLink = (entry: Entry) => {
    const s = entry.session ? detail.sessions.find(x => x.id === entry.session) : undefined
    const action = s ? sessionAction(s) : undefined
    if (!action) return null
    const style = 'flex-none text-[11.5px] text-accent no-underline hover:underline'
    return 'to' in action ? (
      <Link to={action.to} className={style}>
        {t('task.session')}
      </Link>
    ) : (
      <button
        type="button"
        onClick={action.onClick}
        className={`cursor-pointer border-0 bg-transparent p-0 ${style}`}
      >
        {t('task.session')}
      </button>
    )
  }

  return (
    <Frame
      title={t('task.activity')}
      n={merged.length}
      right={
        <button
          type="button"
          aria-pressed={notesOnly}
          onClick={() => setNotesOnly(v => !v)}
          className={`cursor-pointer rounded border-0 px-1.5 text-[12px] ${notesOnly ? 'bg-selected text-text' : 'bg-transparent text-accent hover:underline'}`}
        >
          {t('task.notesOnly')}
        </button>
      }
    >
      <div className="flex flex-col gap-2">
        {notesOnly && !picked.length ? (
          <p className="m-0 text-[12.5px] text-faint">{t('task.noNotes')}</p>
        ) : null}
        {byDay(shown).map(({ day, entries }) => (
          <div key={day} className="flex flex-col gap-1.5">
            <p className="m-0 text-[11.5px] font-medium text-faint">{dayLabel(day)}</p>
            {entries.map(entry => {
              const note = entry.items.find(a => a.kind === 'note')
              const parts = entry.items.filter(a => a.kind !== 'note').map(part)
              return (
                <div key={number.get(entry)} className="flex gap-2">
                  <span className="flex h-5 w-4 flex-none items-center justify-center">{icon(entry)}</span>
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-[13px] leading-5">
                      <span className="font-medium text-text">{who(entry.by)}</span>
                      {parts.map((p, i) => (
                        // biome-ignore lint/suspicious/noArrayIndexKey: the parts of one entry keep their order
                        <span key={i} className="inline-flex items-center gap-1 text-muted">
                          {i ? '· ' : ''}
                          {p}
                        </span>
                      ))}
                      {note && !parts.length ? <span className="text-muted">{t('task.noted')}</span> : null}
                      <span className="ml-auto flex flex-none items-center gap-2">
                        {sessionLink(entry)}
                        <span className="font-mono text-[11px] text-faint">{clock(entry.at)}</span>
                      </span>
                    </div>
                    {note?.text ? (
                      <p className="m-0 rounded-md bg-raised-2 px-2.5 py-1.5 text-[13px] leading-5 whitespace-pre-line text-text [overflow-wrap:anywhere]">
                        {note.text}
                      </p>
                    ) : null}
                  </div>
                </div>
              )
            })}
          </div>
        ))}
        {!notesOnly && !all && picked.length > SHOWN ? (
          <button
            type="button"
            onClick={() => setAll(true)}
            className="cursor-pointer self-start border-0 bg-transparent p-0 text-[12.5px] text-accent hover:underline"
          >
            {t('task.earlier', { n: picked.length - SHOWN })}
          </button>
        ) : null}
      </div>
    </Frame>
  )
}
