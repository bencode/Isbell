// The right column's Tasks, from each machine's goals book, in two tabs, the one last chosen shown:
// Now, what waits for the user first, then what is under way and what is to do, each in groups by
// goal, with the backlog and what was done today folded at the end; Goals, each machine's goals as a
// tree, under its name once more than one has goals, with the tasks not ended under them in the
// order to do them. A goal or a machine folds away, and the goals ended wait folded at the end; each
// stays as it was left.

import { ArrowUpRight, ChevronDown } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link, useLocation } from 'react-router'
import { type Shelf, useGoalShelves, useRunningRoles, useRunningSession } from '../../core/books'
import { useI18n } from '../../core/i18n'
import { setTasksTab, toggleTaskKey, useLocal } from '../../core/prefs'
import { useProjects } from '../../core/space'
import { projectHolding } from '../../model/files/worktrees'
import {
  byGoal,
  ended,
  type Goal,
  type GoalNode,
  goalOrder,
  localDay,
  nowBoard,
  openTree,
  periodLabel,
  type Task,
  type TaskSession,
  taskCount,
} from '../../model/goals'
import { roleKey } from '../../model/roles'
import { closedTabId, withTab } from '../../model/tabs'
import { projectHref } from '../../utils/hrefs'
import { useNow } from '../../utils/time'
import { MachineHeading } from './machine-heading'
import { usePeek } from './peek'
import { GOALS_TAB } from './tab-kinds'
import { type SessionLink, TaskRow } from './task-row'

const INDENT = 14

const startOfDay = (ms: number) => new Date(ms).setHours(0, 0, 0, 0)

function GoalRow(props: { goal: Goal; depth: number; open: boolean; count: number; onToggle: () => void }) {
  const t = useI18n()
  const { goal, depth, open, count, onToggle } = props
  const side = open
    ? [goal.period, goal.due].flatMap(v => (v ? [periodLabel(t.locale, v)] : [])).join(' · ')
    : String(count)
  return (
    <button
      type="button"
      aria-expanded={open}
      onClick={onToggle}
      title={goal.outcome}
      style={{ paddingLeft: 6 + depth * INDENT }}
      className="flex flex-none cursor-pointer items-center gap-1.5 rounded-[7px] border-0 bg-transparent py-1 pr-1.5 text-left hover:bg-hover focus-visible:outline-2 focus-visible:outline-accent"
    >
      <span
        className={`flex w-3 flex-none justify-center text-faint transition-transform duration-100 ${open ? '' : '-rotate-90'}`}
      >
        <ChevronDown aria-hidden size={11} />
      </span>
      <span className="min-w-[26px] flex-none font-mono text-[11px] text-faint">G{goal.id}</span>
      <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-text">{goal.title}</span>
      {side ? <span className="flex-none font-mono text-[11px] text-faint">{side}</span> : null}
    </button>
  )
}

export function TasksView() {
  const t = useI18n()
  const now = useNow()
  const shelves = useGoalShelves()
  const agents = useRunningRoles()
  const running = useRunningSession()
  const projects = useProjects()
  const { taskToggles: toggles, tasksTab } = useLocal().layout
  const { pathname } = useLocation()
  const { open: peekAt } = usePeek()

  if (!shelves.length) return <p className="m-0 px-4 py-3 text-[13px] text-muted">{t('tasks.none')}</p>

  const sessionLinkFor =
    (mid: string) =>
    (s: TaskSession): SessionLink => {
      const live = running(mid, s.agent, s.id)
      if (live) return { live }
      const at = projectHolding(projects, mid, s.dir)
      if (!at) return {}
      return {
        to: {
          pathname: projectHref(at.project.key),
          search: withTab('', closedTabId(mid, s.agent, s.id)),
        },
      }
    }

  // With goals on one machine only, as most have, its name says nothing.
  const named = shelves.length > 1
  const today = localDay(now)
  const items = shelves.flatMap((shelf, n) => {
    const order = goalOrder(shelf.book)
    return shelf.book.tasks.map(task => ({ shelf, task, at: n * 1e6 + (order.get(task.goal) ?? 0) }))
  })
  type Item = (typeof items)[number]

  const row = (where: string, shelf: Shelf, task: Task, goalTag?: string) => {
    const key = `${where}:${shelf.mid}:${task.id}`
    const agent = task.owner ? agents.get(roleKey(shelf.mid, task.owner)) : undefined
    return (
      <TaskRow
        key={key}
        mid={shelf.mid}
        task={task}
        goalTag={goalTag}
        goal={shelf.book.goals.find(g => g.id === task.goal)}
        agent={agent}
        onPeek={agent ? () => peekAt(agent) : undefined}
        onPeekAgent={peekAt}
        sessionLink={sessionLinkFor(shelf.mid)}
        now={now}
        today={today}
      />
    )
  }

  /** A part of Now, its tasks in groups by goal, each under its goal's number and title. */
  const grouped = (where: string, list: Item[]) =>
    byGoal(
      list,
      i => `${i.shelf.mid}:${i.task.goal}`,
      i => i.at,
    ).map(({ key, items: group }) => {
      const { shelf, task } = group[0] as Item
      const goal = shelf.book.goals.find(g => g.id === task.goal)
      return (
        <div key={`${where}:${key}`} className="flex flex-none flex-col">
          <p className="m-0 flex min-w-0 items-center gap-1.5 px-1.5 pt-1.5 pb-0.5 text-[11.5px] text-faint">
            {named ? <span className="flex-none">{shelf.name} ·</span> : null}
            <span className="flex-none font-mono text-[10.5px]">G{task.goal}</span>
            <span className="min-w-0 truncate">{goal?.title}</span>
          </p>
          <div className="flex flex-col pl-2">{group.map(i => row(where, i.shelf, i.task))}</div>
        </div>
      )
    })

  const part = (label: string, n: number, body: ReactNode, tone = 'text-muted') => (
    <section key={label} className="flex flex-none flex-col pb-1.5">
      <h3 className={`m-0 flex items-center gap-1.5 px-1.5 pt-2 pb-0.5 text-[11.5px] font-semibold ${tone}`}>
        {label}
        <span className="font-normal text-faint">{n}</span>
      </h3>
      {body}
    </section>
  )

  const tree = (shelf: Shelf, nodes: GoalNode[], depth: number): ReactNode[] =>
    nodes.flatMap(node => {
      const key = `goal:${shelf.mid}:${node.goal.id}`
      const open = !toggles.includes(key)
      return [
        <GoalRow
          key={key}
          goal={node.goal}
          depth={depth}
          open={open}
          count={taskCount(node)}
          onToggle={() => toggleTaskKey(key)}
        />,
        ...(open
          ? [
              <div
                key={`${key}:tasks`}
                className="flex flex-col"
                style={{ marginLeft: (depth + 1) * INDENT }}
              >
                {node.tasks.map(task => row('tree', shelf, task))}
              </div>,
              ...tree(shelf, node.children, depth + 1),
            ]
          : []),
      ]
    })

  const endedGoals = (shelf: Shelf) => {
    const goals = shelf.book.goals.filter(g => ended(g.state))
    if (!goals.length) return null
    const key = `ended:${shelf.mid}`
    const shown = toggles.includes(key)
    return (
      <>
        <button
          type="button"
          aria-expanded={shown}
          onClick={() => toggleTaskKey(key)}
          className="flex h-6 flex-none cursor-pointer items-center gap-1 rounded-md border-0 bg-transparent px-1.5 text-xs text-faint hover:bg-hover hover:text-text focus-visible:outline-2 focus-visible:outline-accent"
        >
          <span className={`inline-flex transition-transform duration-100 ${shown ? '' : '-rotate-90'}`}>
            <ChevronDown aria-hidden size={11} />
          </span>
          {t('tasks.ended', { n: goals.length })}
        </button>
        {shown
          ? goals.map(goal => (
              <div
                key={goal.id}
                className="flex items-center gap-1.5 py-1 pr-1.5 pl-6 text-[13px] text-faint"
              >
                <span className="min-w-[26px] flex-none font-mono text-[11px]">G{goal.id}</span>
                <span className="min-w-0 truncate">
                  {goal.state === 'done' ? '✓' : '✕'} {goal.title}
                </span>
              </div>
            ))
          : null}
      </>
    )
  }

  const board = nowBoard(items, startOfDay(now))
  const restShown = toggles.includes('now:rest')
  const rest = board.backlog.length + board.doneToday.length
  const nowParts = [
    board.mine.length
      ? part(
          t('tasks.mine'),
          board.mine.length,
          board.mine.map(i =>
            row('mine', i.shelf, i.task, named ? `${i.shelf.name} G${i.task.goal}` : `G${i.task.goal}`),
          ),
          'text-warn',
        )
      : null,
    board.underWay.length
      ? part(t('goals.doing'), board.underWay.length, grouped('doing', board.underWay))
      : null,
    board.todo.length ? part(t('goals.todo'), board.todo.length, grouped('todo', board.todo)) : null,
  ].filter(Boolean)
  // Only what there is: a part with none says nothing.
  const summary = [
    {
      key: 'mine',
      n: board.mine.length,
      text: t('tasks.summaryMine', { n: board.mine.length }),
      tone: 'font-semibold text-warn',
    },
    {
      key: 'doing',
      n: board.underWay.length,
      text: t('tasks.summaryDoing', { n: board.underWay.length }),
      tone: undefined,
    },
    {
      key: 'todo',
      n: board.todo.length,
      text: t('tasks.summaryTodo', { n: board.todo.length }),
      tone: undefined,
    },
    {
      key: 'backlog',
      n: board.backlog.length,
      text: t('tasks.summaryBacklog', { n: board.backlog.length }),
      tone: undefined,
    },
  ].filter(part => part.n > 0)
  const tabs = [
    { value: 'now', label: t('tasks.now'), n: board.mine.length + board.underWay.length + board.todo.length },
    {
      value: 'goals',
      label: t('tasks.goals'),
      n: shelves.flatMap(s => s.book.goals).filter(g => !ended(g.state)).length,
    },
  ] as const
  const goalTrees = () =>
    shelves.map(shelf => {
      const key = `machine:${shelf.mid}`
      const open = !(named && toggles.includes(key))
      return (
        <section key={shelf.mid} className="flex flex-none flex-col pb-2">
          {named ? (
            <MachineHeading
              name={shelf.name}
              count={shelf.book.tasks.filter(task => !ended(task.state)).length}
              asking={0}
              open={open}
              onToggle={() => toggleTaskKey(key)}
            />
          ) : null}
          {open ? (
            <>
              {tree(shelf, openTree(shelf.book), 0)}
              {endedGoals(shelf)}
            </>
          ) : null}
        </section>
      )
    })
  const body =
    tasksTab === 'goals' ? (
      goalTrees()
    ) : (
      <>
        {nowParts.length ? (
          nowParts
        ) : (
          <p className="m-0 px-1 py-2 text-[13px] text-muted">{t('tasks.nothingNow')}</p>
        )}
        {rest ? (
          <button
            type="button"
            aria-expanded={restShown}
            onClick={() => toggleTaskKey('now:rest')}
            className="mt-1 flex h-6 flex-none cursor-pointer items-center gap-1 rounded-md border-0 bg-transparent px-1.5 text-xs text-faint hover:bg-hover hover:text-text focus-visible:outline-2 focus-visible:outline-accent"
          >
            <span
              className={`inline-flex transition-transform duration-100 ${restShown ? '' : '-rotate-90'}`}
            >
              <ChevronDown aria-hidden size={11} />
            </span>
            {t('tasks.rest', { backlog: board.backlog.length, done: board.doneToday.length })}
          </button>
        ) : null}
        {rest && restShown ? (
          <>
            {board.backlog.length
              ? part(t('goals.backlog'), board.backlog.length, grouped('backlog', board.backlog))
              : null}
            {board.doneToday.length
              ? part(t('goals.done'), board.doneToday.length, grouped('done', board.doneToday))
              : null}
          </>
        ) : null}
      </>
    )
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-auto px-2 pt-1.5 pb-3.5">
      <div className="flex items-center gap-0.5 pb-1">
        {tabs.map(({ value, label, n }) => (
          <button
            key={value}
            type="button"
            aria-pressed={tasksTab === value}
            onClick={() => setTasksTab(value)}
            className={`inline-flex h-6 flex-none cursor-pointer items-center gap-1.5 rounded-md border-0 px-2 text-xs whitespace-nowrap transition-colors duration-75 hover:text-text focus-visible:outline-2 focus-visible:outline-accent ${tasksTab === value ? 'bg-selected font-medium text-text' : 'bg-transparent text-muted hover:bg-hover'}`}
          >
            {label}
            <span className="font-normal text-faint">{n}</span>
          </button>
        ))}
        {/* Opened again, the tab is shown where it stands. */}
        <Link
          to={{ pathname, search: withTab('', GOALS_TAB) }}
          className="ml-auto inline-flex h-[22px] items-center gap-1 rounded-md px-1.5 text-[11.5px] text-accent no-underline hover:bg-accent-soft focus-visible:outline-2 focus-visible:outline-accent"
        >
          {t('tasks.all')}
          <ArrowUpRight size={11} />
        </Link>
      </div>
      {summary.length ? (
        <p className="m-0 px-1 pb-1 text-xs text-muted">
          {summary.map(({ key, text, tone }, i) => (
            <span key={key} className={tone}>
              {i ? ' · ' : ''}
              {text}
            </span>
          ))}
        </p>
      ) : null}
      {body}
    </div>
  )
}
