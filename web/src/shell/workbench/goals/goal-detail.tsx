// What a goal opened in the Goals tab is, under its row: the short of it side by side, what counts
// as done, the notes and link a line each. A file it links to opens in a tab. A task opened shows
// in the task pane beside the list instead.

import type { ReactNode } from 'react'
import { useI18n } from '../../../core/i18n'
import { type Goal, type Progress, periodLabel } from '../../../model/goals'
import { LinkValue } from '../task-detail/link-value'

/** A label, its value, and whether it takes a line of its own. */
type Field = [string, ReactNode, boolean?]

/** `inset`: how far in it starts, for its text to line up with the row's title. */
function Fields({ fields, inset }: { fields: Field[]; inset: number }) {
  return (
    <dl
      style={{ marginLeft: inset }}
      className="m-0 mt-0.5 mr-2 mb-1.5 grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-x-7 gap-y-[7px] rounded-lg border border-line bg-raised px-3.5 pt-2.5 pb-3 text-[12.5px]"
    >
      {fields
        .filter(([, value]) => value !== undefined && value !== null && value !== '')
        .map(([label, value, wide]) => (
          <div
            key={label}
            className={`grid grid-cols-[72px_minmax(0,1fr)] gap-3 ${wide ? 'col-span-full' : ''}`}
          >
            <dt className="whitespace-nowrap text-faint">{label}</dt>
            <dd className="m-0 whitespace-pre-line [overflow-wrap:anywhere]">{value}</dd>
          </div>
        ))}
    </dl>
  )
}

type Common = { mid: string; inset: number; day: (ms: number) => string }

export function GoalDetail({
  mid,
  goal,
  progress,
  inset,
  day,
}: Common & { goal: Goal; progress: Progress | undefined }) {
  const t = useI18n()
  const state =
    goal.state === 'open'
      ? t('goals.doing')
      : goal.endedAt &&
        t(goal.state === 'done' ? 'goals.doneOn' : 'goals.droppedOn', { d: day(goal.endedAt) })
  return (
    <Fields
      inset={inset}
      fields={[
        [t('goals.state'), state],
        [t('goals.period'), goal.period && `${periodLabel(t.locale, goal.period)} (${goal.period})`],
        [t('goals.due'), goal.due],
        [t('goals.progress'), progress?.total ? `${progress.done} / ${progress.total}` : undefined],
        [t('tasks.outcome'), goal.outcome, true],
        [t('tasks.text'), goal.text, true],
        [t('tasks.link'), goal.link && <LinkValue mid={mid} value={goal.link} />, true],
      ]}
    />
  )
}
