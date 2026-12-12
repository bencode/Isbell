// A phone's Tasks tab, from each machine's goals book, as a computer's right column has it, in two
// parts, the one last chosen shown: Now, what waits for the user first, then what is under way and
// what is to do, each in groups by goal, with the backlog and what was done today folded at the end;
// Goals, each machine's goals not ended as trees with their tasks not ended under them, the goals
// ended folded at the end. Each opens what it is; its plus hands a role new work. The page scrolls.

import { ChevronDown, Plus } from 'lucide-react'
import { Link } from 'react-router'
import { Segmented } from '../../../components/segmented'
import { useGoalShelves } from '../../../core/books'
import { useI18n } from '../../../core/i18n'
import { setTasksTab, toggleTaskKey, useLocal } from '../../../core/prefs'
import { byGoal, ended, localDay, nowBoard, openTree, orderedTasks } from '../../../model/goals'
import { useNow } from '../../../utils/time'
import { PhoneBar, TAP } from '../bar'
import { MoreMenu } from '../more-menu'
import { usePlaceKept } from '../page-place'
import { TabBar, TabTitle, UNDER_TABS } from '../tab-bar'
import { GoalGroup, GoalList, GoalTree, type Item, Section, TaskList } from './parts'

const startOfDay = (ms: number) => new Date(ms).setHours(0, 0, 0, 0)

type Ordered = Item & { at: number }

/** A line that folds what follows it away, or brings it back. */
function Fold({ open, onToggle, children }: { open: boolean; onToggle: () => void; children: string }) {
  return (
    <button
      type="button"
      aria-expanded={open}
      onClick={onToggle}
      className="mx-4 mt-3 flex min-h-9 cursor-pointer items-center gap-1.5 border-0 bg-transparent p-0 text-[12.5px] text-faint active:text-text"
    >
      <ChevronDown
        aria-hidden
        size={14}
        className={`transition-transform duration-100 ${open ? '' : '-rotate-90'}`}
      />
      {children}
    </button>
  )
}

export function PhoneTasks() {
  usePlaceKept('tasks')
  const t = useI18n()
  const now = useNow()
  const today = localDay(now)
  const shelves = useGoalShelves()
  const { taskToggles: toggles, tasksTab } = useLocal().layout
  // With goals on one machine only, as most have, its name says nothing.
  const named = shelves.length > 1
  const board = nowBoard(orderedTasks(shelves), startOfDay(now))

  /** A part of Now, its tasks in groups by goal. */
  const grouped = (key: string, title: string, list: Ordered[]) =>
    list.length ? (
      <Section key={key} title={title} count={list.length}>
        {byGoal(
          list,
          i => `${i.shelf.mid}:${i.task.goal}`,
          i => i.at,
        ).map(group => (
          <GoalGroup key={group.key} items={group.items} named={named} today={today} />
        ))}
      </Section>
    ) : null

  const restOpen = toggles.includes('now:rest')
  const rest = board.backlog.length + board.doneToday.length
  const summary = [
    { key: 'mine', n: board.mine.length, text: t('tasks.summaryMine', { n: board.mine.length }) },
    { key: 'doing', n: board.underWay.length, text: t('tasks.summaryDoing', { n: board.underWay.length }) },
    { key: 'todo', n: board.todo.length, text: t('tasks.summaryTodo', { n: board.todo.length }) },
    { key: 'backlog', n: board.backlog.length, text: t('tasks.summaryBacklog', { n: board.backlog.length }) },
  ].filter(part => part.n > 0)
  const nowCount = board.mine.length + board.underWay.length + board.todo.length

  const nowPart = (
    <>
      {summary.length ? (
        <p className="m-0 px-5 pt-1.5 text-[12.5px] text-muted">
          {summary.map(({ key, text }, i) => (
            <span key={key} className={key === 'mine' ? 'font-semibold text-warn' : undefined}>
              {i ? ' · ' : ''}
              {text}
            </span>
          ))}
        </p>
      ) : null}
      {board.mine.length ? (
        <Section title={t('tasks.mine')} count={board.mine.length} tone="text-warn">
          <TaskList items={board.mine} mine named={named} today={today} />
        </Section>
      ) : null}
      {grouped('doing', t('goals.doing'), board.underWay)}
      {grouped('todo', t('goals.todo'), board.todo)}
      {nowCount ? null : <p className="m-0 px-5 pt-4 text-[13px] text-muted">{t('tasks.nothingNow')}</p>}
      {rest ? (
        <Fold open={restOpen} onToggle={() => toggleTaskKey('now:rest')}>
          {t('tasks.rest', { backlog: board.backlog.length, done: board.doneToday.length })}
        </Fold>
      ) : null}
      {rest && restOpen ? (
        <>
          {grouped('backlog', t('goals.backlog'), board.backlog)}
          {grouped('done', t('goals.done'), board.doneToday)}
        </>
      ) : null}
    </>
  )

  const goalsPart = shelves.map(shelf => {
    const nodes = openTree(shelf.book)
    const endedGoals = shelf.book.goals.filter(g => ended(g.state))
    if (!nodes.length && !endedGoals.length) return null
    const key = `ended:${shelf.mid}`
    const endedOpen = toggles.includes(key)
    return (
      <section key={shelf.mid} className="flex flex-col">
        {named ? (
          <p className="m-0 flex items-center gap-2 px-5 pt-4 text-[11.5px] text-faint after:h-px after:flex-1 after:bg-line">
            {shelf.name} · {shelf.book.tasks.filter(task => !ended(task.state)).length}
          </p>
        ) : null}
        {nodes.length ? (
          <div className="flex flex-col gap-2 px-3 pt-3">
            <GoalTree shelf={shelf} nodes={nodes} today={today} />
          </div>
        ) : null}
        {endedGoals.length ? (
          <Fold open={endedOpen} onToggle={() => toggleTaskKey(key)}>
            {t('tasks.ended', { n: endedGoals.length })}
          </Fold>
        ) : null}
        {endedGoals.length && endedOpen ? (
          <div className="px-3 pt-1">
            <GoalList shelf={shelf} goals={endedGoals} />
          </div>
        ) : null}
      </section>
    )
  })

  const tabs = [
    { value: 'now' as const, label: t('tasks.now'), n: nowCount },
    {
      value: 'goals' as const,
      label: t('tasks.goals'),
      n: shelves.flatMap(s => s.book.goals).filter(g => !ended(g.state)).length,
    },
  ]

  return (
    <div className="flex min-h-dvh flex-col">
      <PhoneBar>
        <TabTitle>{t('workbench.tasks')}</TabTitle>
        <Link to="/tasks/new" aria-label={t('mobile.newTask')} className={TAP}>
          <span className="grid size-[30px] place-items-center rounded-full bg-accent text-accent-ink">
            <Plus size={18} strokeWidth={2.4} />
          </span>
        </Link>
        <MoreMenu />
      </PhoneBar>
      <main className={`flex-1 ${UNDER_TABS}`}>
        {shelves.length ? (
          <>
            <div className="px-4 pt-2.5">
              <Segmented
                label={t('workbench.tasks')}
                value={tasksTab}
                onChange={setTasksTab}
                segments={tabs.map(({ value, label, n }) => ({
                  value,
                  label: (
                    <>
                      {label}
                      <span className="font-mono text-[11.5px] font-normal text-faint">{n}</span>
                    </>
                  ),
                }))}
              />
            </div>
            {tasksTab === 'goals' ? (
              goalsPart.some(Boolean) ? (
                goalsPart
              ) : (
                <p className="m-0 px-5 pt-4 text-[13px] text-muted">{t('tasks.none')}</p>
              )
            ) : (
              nowPart
            )}
          </>
        ) : (
          <p className="m-0 px-4 py-6 text-center text-muted">{t('tasks.none')}</p>
        )}
      </main>
      <TabBar />
    </div>
  )
}
