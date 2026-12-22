// The right column's Tasks, from each machine's goals book, in two tabs, the one last chosen shown:
// Now, what waits for the user first, then what is under way and what is to do, each in groups by
// goal, with the backlog and what was done today folded at the end; Goals, each machine's goals as a
// tree, under its name once more than one has goals, with the tasks not ended under them in the
// order to do them. Each goal says how far it is. A goal or a machine folds away, and the goals ended
// wait folded at the end; each stays as it was left.

import { ArrowUpRight, ChevronDown, ChevronRight } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link, useLocation } from 'react-router'
import { type Shelf, useGoalShelves, useRunningRoles } from '../../core/books'
import { useI18n } from '../../core/i18n'
import { setTasksTab, toggleTaskKey, useLocal } from '../../core/prefs'
import {
  byGoal,
  ended,
  type Goal,
  type GoalNode,
  localDay,
  nowBoard,
  openTree,
  orderedTasks,
  type Progress,
  periodLabel,
  progressOf,
  type Task,
} from '../../model/goals'
import { roleKey } from '../../model/roles'
import { withTab } from '../../model/tabs'
import { useNow } from '../../utils/time'
import { ColumnTools, GroupHeading, ToolButton } from './column'
import { usePeek } from './peek'
import { GOALS_TAB } from './tab-kinds'
import { TaskRow } from './task-row'

const startOfDay = (ms: number) => new Date(ms).setHours(0, 0, 0, 0)

/** How many of a goal's tasks are done, once it has any. */
function Done({ progress }: { progress: Progress | undefined }) {
  const t = useI18n()
  if (!progress?.total) return null
  return (
    <span title={t('goals.progress')} className="flex-none font-mono text-xs">
      {progress.done}/{progress.total}
    </span>
  )
}

type GoalRowProps = { goal: Goal; progress: Progress | undefined; open: boolean; onToggle: () => void }

function GoalRow({ goal, progress, open, onToggle }: GoalRowProps) {
  const t = useI18n()
  const Chevron = open ? ChevronDown : ChevronRight
  const when = [goal.period, goal.due].flatMap(v => (v ? [periodLabel(t.locale, v)] : [])).join(' · ')
  return (
    <button
      type="button"
      aria-expanded={open}
      onClick={onToggle}
      title={goal.outcome}
      className="relative flex w-full cursor-pointer items-baseline gap-[7px] border-0 bg-transparent pt-1.5 pr-3.5 pb-1 pl-12 text-left text-[13px] leading-5 hover:bg-(--row-hover) hover:[--faint:var(--muted)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
    >
      <Chevron aria-hidden size={12} className="absolute top-2.5 left-5 text-faint" />
      <span className="min-w-0 font-semibold text-text [overflow-wrap:anywhere]">{goal.title}</span>
      {when ? <span className="flex-none text-xs text-faint">{when}</span> : null}
      <span className="ml-auto flex flex-none items-baseline gap-[7px] text-muted">
        <Done progress={progress} />
        <span className="font-mono text-xs text-faint">G{goal.id}</span>
      </span>
    </button>
  )
}

export function TasksView() {
  const t = useI18n()
  const now = useNow()
  const shelves = useGoalShelves()
  const agents = useRunningRoles()
  const { taskToggles: toggles, tasksTab } = useLocal().layout
  const { pathname } = useLocation()
  const { open: peekAt } = usePeek()

  if (!shelves.length) return <p className="m-0 px-3.5 py-3 text-[13px] text-muted">{t('tasks.none')}</p>

  // With goals on one machine only, as most have, its name says nothing.
  const named = shelves.length > 1
  const today = localDay(now)
  const items = orderedTasks(shelves)
  type Item = (typeof items)[number]
  const progress = new Map(shelves.map(s => [s.mid, progressOf(s.book)]))

  const row = (shelf: Shelf, task: Task, mine?: string) => {
    const agent = task.owner ? agents.get(roleKey(shelf.mid, task.owner)) : undefined
    return (
      <TaskRow
        key={`${shelf.mid}:${task.id}`}
        mid={shelf.mid}
        task={task}
        mine={mine}
        goal={shelf.book.goals.find(g => g.id === task.goal)}
        agent={agent}
        onPeek={agent ? () => peekAt(agent) : undefined}
        onPeekAgent={peekAt}
        now={now}
        today={today}
      />
    )
  }

  /** A part of Now, its tasks in groups by goal, each under its goal's number and title. */
  const grouped = (list: Item[]) =>
    byGoal(
      list,
      i => `${i.shelf.mid}:${i.task.goal}`,
      i => i.at,
    ).map(({ key, items: group }) => {
      const { shelf, task } = group[0] as Item
      const goal = shelf.book.goals.find(g => g.id === task.goal)
      return (
        <div
          key={key}
          className="relative not-first-of-type:mt-1 not-first-of-type:before:absolute not-first-of-type:before:top-0 not-first-of-type:before:right-0 not-first-of-type:before:left-12 not-first-of-type:before:border-t not-first-of-type:before:border-line last:pb-1.5"
        >
          <p className="m-0 flex min-w-0 items-baseline gap-[7px] pt-[5px] pr-3.5 pb-px pl-12 text-xs leading-[18px] text-faint">
            {named ? <span className="flex-none">{shelf.name}</span> : null}
            <span className="flex-none font-mono">G{task.goal}</span>
            <span className="mr-auto min-w-0 truncate">{goal?.title}</span>
            <Done progress={progress.get(shelf.mid)?.get(task.goal)} />
          </p>
          {group.map(i => row(i.shelf, i.task))}
        </div>
      )
    })

  const board = nowBoard(items, startOfDay(now))
  const nowParts = [
    {
      key: 'mine',
      label: t('tasks.mine'),
      list: board.mine,
      tone: 'warn' as const,
      body: () => (
        <div className="pb-1.5">
          {board.mine.map(i =>
            row(i.shelf, i.task, named ? `G${i.task.goal} ${i.shelf.name}` : `G${i.task.goal}`),
          )}
        </div>
      ),
    },
    { key: 'doing', label: t('goals.doing'), list: board.underWay },
    { key: 'todo', label: t('goals.todo'), list: board.todo },
    { key: 'backlog', label: t('goals.backlog'), list: board.backlog, folds: true },
    { key: 'done', label: t('tasks.doneToday'), list: board.doneToday, folds: true },
  ].filter(part => part.list.length)
  const nowCount = board.mine.length + board.underWay.length + board.todo.length

  const nowTab = () => (
    <>
      {nowCount ? null : <p className="m-0 px-3.5 py-3 text-[13px] text-muted">{t('tasks.nothingNow')}</p>}
      {nowParts.map(({ key, label, list, tone, body, folds }) => {
        const toggle = `now:${key}`
        const open = !folds || toggles.includes(toggle)
        return (
          <section key={key} className="border-line not-first-of-type:border-t">
            <GroupHeading
              label={label}
              count={list.length}
              tone={tone}
              sticky
              fold={folds ? { open, onToggle: () => toggleTaskKey(toggle) } : undefined}
            />
            {open ? (body?.() ?? grouped(list)) : null}
          </section>
        )
      })}
    </>
  )

  const tree = (shelf: Shelf, { goal, tasks, children }: GoalNode): ReactNode => {
    const key = `goal:${shelf.mid}:${goal.id}`
    const open = !toggles.includes(key)
    return (
      <>
        <GoalRow
          goal={goal}
          progress={progress.get(shelf.mid)?.get(goal.id)}
          open={open}
          onToggle={() => toggleTaskKey(key)}
        />
        {open ? (
          <>
            {tasks.map(task => row(shelf, task))}
            {children.map(child => (
              <div key={`goal:${child.goal.id}`} className="ml-4">
                {tree(shelf, child)}
              </div>
            ))}
          </>
        ) : null}
      </>
    )
  }

  const endedGoals = (shelf: Shelf) => {
    const goals = shelf.book.goals.filter(g => ended(g.state))
    if (!goals.length) return null
    const key = `ended:${shelf.mid}`
    const open = toggles.includes(key)
    return (
      <div className="border-t border-line first:border-t-0">
        <GroupHeading
          label={t('tasks.endedGoals')}
          count={goals.length}
          fold={{ open, onToggle: () => toggleTaskKey(key) }}
        />
        {open
          ? goals.map(goal => (
              <div
                key={goal.id}
                className="flex items-baseline gap-2 py-1 pr-3.5 pl-12 text-[13px] leading-5 text-muted"
              >
                <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                  {goal.state === 'done' ? '✓' : '✕'} {goal.title}
                </span>
                <span className="flex-none font-mono text-xs text-faint">G{goal.id}</span>
              </div>
            ))
          : null}
      </div>
    )
  }

  const goalsTab = () =>
    shelves.map(shelf => {
      const key = `machine:${shelf.mid}`
      const open = !(named && toggles.includes(key))
      return (
        <section key={shelf.mid} className="border-line not-first-of-type:border-t">
          {named ? (
            <GroupHeading
              label={shelf.name}
              count={shelf.book.tasks.filter(task => !ended(task.state)).length}
              sticky
              fold={{ open, onToggle: () => toggleTaskKey(key) }}
            />
          ) : null}
          {open ? (
            <div>
              {openTree(shelf.book).map(node => (
                <div key={node.goal.id} className="border-t border-line pt-[3px] pb-[5px] first:border-t-0">
                  {tree(shelf, node)}
                </div>
              ))}
              {endedGoals(shelf)}
            </div>
          ) : null}
        </section>
      )
    })

  const goalCount = shelves.flatMap(s => s.book.goals).filter(g => !ended(g.state)).length
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ColumnTools>
        <ToolButton on={tasksTab === 'now'} onClick={() => setTasksTab('now')} count={nowCount}>
          {t('tasks.now')}
        </ToolButton>
        <ToolButton on={tasksTab === 'goals'} onClick={() => setTasksTab('goals')} count={goalCount}>
          {t('tasks.goals')}
        </ToolButton>
        {/* Opened again, the tab is shown where it stands. */}
        <Link
          to={{ pathname, search: withTab('', GOALS_TAB) }}
          className="ml-auto inline-flex h-6 flex-none items-center gap-1 rounded-md px-2 text-xs text-accent no-underline hover:bg-accent-soft focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
        >
          {t('tasks.all')}
          <ArrowUpRight aria-hidden size={12} />
        </Link>
      </ColumnTools>
      <div key={tasksTab} className="min-h-0 flex-1 scroll-pt-[30px] overflow-auto pb-3.5">
        {tasksTab === 'goals' ? goalsTab() : nowTab()}
      </div>
    </div>
  )
}
