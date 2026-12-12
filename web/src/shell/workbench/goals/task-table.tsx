// The All tasks list as a table: a head whose number, due and priority sort it, the groups under
// their heads (a goal's with its progress, folded once the goal has ended), and a row a task. It
// knows only what it is given, for the archived list to use too.

import { ArrowDown, ArrowUp, ChevronDown } from 'lucide-react'
import type { ReactNode } from 'react'
import { useI18n } from '../../../core/i18n'
import { DueTag, OwnerFace, StateRing } from '../../../features/task/task-bits'
import { ended, type Goal, goalChain, ownerLabel, type Progress, periodLabel } from '../../../model/goals'
import type { Placed } from '../../../model/projects'
import type { Group, Row, Sort, SortKey } from '../../../model/task-list'
import { shortDay } from '../../../utils/time'
import { PRIORITIES } from '../task-row'
import { GoalDetail } from './goal-detail'
import { RestoreButton } from './restore-button'

// Narrow, as beside both right columns, a row leaves out its goal and priority.
const COLS =
  'grid-cols-[14px_40px_minmax(0,1fr)_150px_110px_64px_36px] @max-[620px]:grid-cols-[14px_40px_minmax(0,1fr)_110px_64px]'
// Archived, every task ended: one more column, when it ended.
const ARCHIVED_COLS =
  'grid-cols-[14px_40px_minmax(0,1fr)_150px_110px_64px_36px_56px] @max-[620px]:grid-cols-[14px_40px_minmax(0,1fr)_110px_64px]'
const WIDE = '@max-[620px]:hidden'
const ROW = 'relative grid min-h-[30px] items-center gap-2 rounded-[7px] pr-2 pl-2 text-[13px]'
const OVER =
  'min-w-0 cursor-pointer truncate border-0 bg-transparent p-0 text-left outline-none after:absolute after:inset-0 after:rounded-[7px] focus-visible:after:outline-2 focus-visible:after:outline-accent'
const SELECTED = 'bg-selected shadow-[inset_2px_0_0_var(--accent)]'
const HEAD = 'flex min-h-[30px] items-center gap-2 rounded-[7px] px-1.5 pt-2 text-[13px]'

/** `text` with what `needle` finds in it marked. */
function marked(text: string, needle: string | undefined): ReactNode {
  if (!needle) return text
  const at = text.toLowerCase().indexOf(needle.toLowerCase())
  if (at < 0) return text
  const end = at + needle.length
  return (
    <>
      {text.slice(0, at)}
      <mark className="rounded-[3px] bg-accent-soft text-inherit">{text.slice(at, end)}</mark>
      {marked(text.slice(end), needle)}
    </>
  )
}

/** How a group folds: by its key in the folds, which fold it; one whose goal has ended starts
 * folded, and its key there opens it. */
const foldOf = (g: Group) =>
  g.kind === 'goal' && g.goal && ended(g.goal.state)
    ? { key: `open:${g.key}`, folded: true }
    : { key: g.key, folded: false }

export function TaskTable({
  groups,
  goalsOf,
  named,
  machineName,
  sort,
  onSort,
  picked,
  onPick,
  folds,
  onFold,
  goalOpen,
  onGoalOpen,
  now,
  today,
  agentOf,
  progressOf,
  needle,
  archived = false,
  archiveLabel,
}: {
  groups: Group[]
  goalsOf: (mid: string) => Goal[]
  /** Whether a goal's head names its machine, there being more than one. */
  named: boolean
  machineName: (mid: string) => string
  sort: Sort | undefined
  onSort: (key: SortKey) => void
  /** `archive`, when given, tells apart the same task in two archive files. */
  picked: { mid: string; id: number; archive?: string } | null
  onPick: (row: Row) => void
  folds: ReadonlySet<string>
  onFold: (key: string) => void
  /** The goal group whose goal is opened under its head, by its key. */
  goalOpen: string | null
  onGoalOpen: (key: string) => void
  now: number
  today: string
  agentOf: (mid: string, owner: string) => Placed | undefined
  progressOf: (mid: string, goal: number) => Progress | undefined
  needle: string | undefined
  /** Whether the rows are archived: then each shows when it ended, and its due day as it was. */
  archived?: boolean
  /** How an archive file is called, for its group's head. */
  archiveLabel?: (name: string) => { day: string; what: string } | undefined
}) {
  const t = useI18n()
  const cols = archived ? ARCHIVED_COLS : COLS
  const isPicked = (r: Row) =>
    r.mid === picked?.mid &&
    r.task.id === picked.id &&
    (picked.archive === undefined || r.archive === picked.archive)
  const day = (ms: number) => shortDay(t.locale, ms, now, t('sessions.yesterday'))
  const byGoal = groups[0]?.kind === 'goal'

  const sortHead = (key: SortKey, label: string, extra = '') => {
    const on = sort?.key === key
    const Arrow = sort?.desc ? ArrowDown : ArrowUp
    return (
      <button
        type="button"
        onClick={() => onSort(key)}
        aria-pressed={on}
        aria-label={on ? `${label}, ${t(sort?.desc ? 'list.sortDesc' : 'list.sortAsc')}` : label}
        className={`inline-flex cursor-pointer items-center gap-0.5 border-0 bg-transparent p-0 text-[11px] hover:text-text ${on ? 'text-text' : 'text-faint'} ${extra}`}
      >
        {label}
        {on ? <Arrow size={10} /> : null}
      </button>
    )
  }

  const row = (r: Row) => {
    const { mid, task } = r
    const opened = isPicked(r)
    const chain = goalChain(goalsOf(mid), task.goal)
    const own = chain.at(-1)
    // By goal, the head names the top goal: the column says only a goal under it.
    const goal = byGoal ? (chain.length > 1 ? own : undefined) : chain[0]
    const owner = task.owner ? ownerLabel(task.owner, t('tasks.me')) : undefined
    return (
      <div
        key={`${mid}:${r.archive ?? ''}:${task.id}`}
        className={`${ROW} ${cols} ${opened ? SELECTED : 'hover:bg-hover'}`}
      >
        <StateRing state={task.state} />
        <span className="font-mono text-[11px] text-faint">T{task.id}</span>
        <button
          type="button"
          aria-pressed={opened}
          onClick={() => onPick({ mid, task })}
          className={`${OVER} ${ended(task.state) ? 'text-faint' : 'text-text'} ${task.state === 'dropped' ? 'line-through decoration-line-strong' : ''}`}
        >
          {marked(task.title, needle)}
        </button>
        <span className={`truncate text-xs text-muted ${WIDE}`} title={goal?.title}>
          {goal ? (
            <>
              <span className="font-mono text-[10.5px] text-faint">G{goal.id}</span> {goal.title}
            </>
          ) : null}
        </span>
        <span className="flex min-w-0 items-center gap-1.5 text-xs">
          {task.owner ? (
            <>
              <OwnerFace owner={task.owner} agent={agentOf(mid, task.owner)} />
              <span className="truncate text-muted">{owner}</span>
            </>
          ) : (
            <span className="text-faint">{t('list.noOwner')}</span>
          )}
        </span>
        <span className="flex">
          {archived ? (
            <span className="font-mono text-[10.5px] text-faint">
              {task.due ? (periodLabel(t.locale, task.due) ?? task.due) : '—'}
            </span>
          ) : ended(task.state) ? (
            <span className="font-mono text-[10.5px] text-faint">
              {task.endedAt ? day(task.endedAt) : null}
            </span>
          ) : task.due ? (
            <DueTag due={task.due} today={today} />
          ) : (
            <span className="text-faint">—</span>
          )}
        </span>
        <span
          className={`font-mono text-[10.5px] font-semibold ${WIDE} ${task.priority ? PRIORITIES[task.priority] : ''}`}
        >
          {task.priority}
        </span>
        {archived ? (
          <span className={`font-mono text-[10.5px] text-faint ${WIDE}`}>
            {task.endedAt ? day(task.endedAt) : null}
          </span>
        ) : null}
      </div>
    )
  }

  // Held open, a group's fold does nothing, and says why.
  const fold = (key: string, open: boolean, held: boolean) => (
    <button
      type="button"
      aria-expanded={open}
      disabled={held}
      title={held ? t('list.forcedOpen') : undefined}
      onClick={() => onFold(key)}
      className="flex flex-none cursor-pointer justify-center rounded border-0 bg-transparent p-0 text-faint hover:text-text focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-default disabled:opacity-40 disabled:hover:text-faint"
    >
      <ChevronDown size={12} className={open ? '' : '-rotate-90'} />
    </button>
  )
  const count = (n: number) => <span className="text-[11px] text-faint">{t('list.count', { n })}</span>

  const group = (g: Group) => {
    if (g.kind === 'none') return <div key={g.key}>{g.rows.map(row)}</div>
    const { key: foldKey, folded } = foldOf(g)
    // Folded by default or by hand, a group opens to show what was searched for or picked in it.
    const held = !!needle || g.rows.some(isPicked)
    const open = held || (folded ? folds.has(foldKey) : !folds.has(foldKey))
    let head: ReactNode
    if (g.kind === 'goal') {
      const goal = g.goal
      const progress = goal ? progressOf(g.mid, goal.id) : undefined
      const side = goal
        ? ended(goal.state)
          ? goal.endedAt &&
            t(goal.state === 'done' ? 'goals.doneOn' : 'goals.droppedOn', { d: day(goal.endedAt) })
          : [goal.period, goal.due].flatMap(v => (v ? [periodLabel(t.locale, v) ?? v] : [])).join(' · ')
        : undefined
      head = (
        <>
          {fold(foldKey, open, held)}
          {named ? <span className="flex-none text-xs text-faint">{machineName(g.mid)} ·</span> : null}
          {goal ? (
            <button
              type="button"
              aria-expanded={goalOpen === g.key}
              onClick={() => onGoalOpen(g.key)}
              className={`min-w-0 cursor-pointer truncate border-0 bg-transparent p-0 text-left hover:underline ${ended(goal.state) ? 'font-medium text-faint' : 'font-semibold text-text'}`}
            >
              <span className="mr-1.5 font-mono text-[11px] font-normal text-faint">G{goal.id}</span>
              {goal.state === 'done' ? '✓ ' : goal.state === 'dropped' ? '✕ ' : ''}
              {goal.title}
            </button>
          ) : (
            <span className="font-semibold text-muted">{t('list.noGoal')}</span>
          )}
          {count(g.rows.length)}
          <span className="ml-auto flex flex-none items-center gap-3 font-mono text-[11px] text-faint">
            {progress?.total ? (
              <span>
                {progress.done}/{progress.total}
              </span>
            ) : null}
            {side ? <span>{side}</span> : null}
          </span>
        </>
      )
    } else if (g.kind === 'state') {
      head = (
        <>
          {fold(foldKey, open, held)}
          <StateRing state={g.state} />
          <span className="font-semibold">{t(`goals.${g.state}`)}</span>
          {count(g.rows.length)}
        </>
      )
    } else if (g.kind === 'archive') {
      const label = archiveLabel?.(g.name)
      const mid = g.rows[0]?.mid
      head = (
        <>
          {fold(foldKey, open, held)}
          <span className="min-w-0 truncate font-semibold">
            {label ? `${label.day} · ${label.what}` : g.name}
          </span>
          {count(g.rows.length)}
          <span className="min-w-0 truncate font-mono text-[11px] text-faint">{g.name}</span>
          <span className="ml-auto flex-none">{mid ? <RestoreButton mid={mid} name={g.name} /> : null}</span>
        </>
      )
    } else {
      head = (
        <>
          {fold(foldKey, open, held)}
          {g.owner ? <OwnerFace owner={g.owner} /> : null}
          <span className="font-semibold">
            {g.owner ? ownerLabel(g.owner, t('tasks.me')) : t('list.noOwner')}
          </span>
          {count(g.rows.length)}
        </>
      )
    }
    return (
      <section key={g.key} className="flex flex-col">
        <div className={HEAD}>{head}</div>
        {g.kind === 'goal' && g.goal && goalOpen === g.key ? (
          <GoalDetail
            mid={g.mid}
            goal={g.goal}
            progress={progressOf(g.mid, g.goal.id)}
            inset={22}
            day={day}
          />
        ) : null}
        {open ? g.rows.map(row) : null}
      </section>
    )
  }

  return (
    <>
      <div className={`sticky top-0 z-[2] -mt-2 grid gap-2 bg-bg pt-2 pr-2 pb-1 pl-2 ${cols}`}>
        <span />
        {sortHead('id', t('list.col.id'))}
        <span className="text-[11px] text-faint">{t('list.col.title')}</span>
        <span className={`text-[11px] text-faint ${WIDE}`}>{t('list.col.goal')}</span>
        <span className="text-[11px] text-faint">{t('list.col.owner')}</span>
        {/* Archived, every task has ended, and an ended task's due day sorts as none. */}
        {archived ? (
          <span className="text-[11px] text-faint">{t('list.col.due')}</span>
        ) : (
          sortHead('due', t('list.col.due'))
        )}
        {sortHead('priority', t('list.col.priority'), WIDE)}
        {archived ? <span className={`text-[11px] text-faint ${WIDE}`}>{t('list.col.ended')}</span> : null}
      </div>
      {groups.map(group)}
    </>
  )
}
