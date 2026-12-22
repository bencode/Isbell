// The right column's Messages, from each machine's messages book: those that wait on the user, then the
// rest, each the latest active first, a reply bringing its message up. A message's sender is looked at
// while it runs, its record opened once it ended; its task opens in All tasks.

import { useState } from 'react'
import { flushSync } from 'react-dom'
import { useLocation } from 'react-router'
import {
  type Posted,
  useGoalShelves,
  useMessageFeed,
  useRunningRoles,
  useRunningSession,
} from '../../core/books'
import { useI18n } from '../../core/i18n'
import { setTaskPick } from '../../core/prefs'
import { useProjects } from '../../core/space'
import { AGENT_NAMES } from '../../features/session/session-row'
import { effectiveChoices } from '../../model/choices'
import { projectHolding } from '../../model/files/worktrees'
import { asksYou, type Link, type Message, parseLink } from '../../model/messages'
import { roleKey } from '../../model/roles'
import { closedTabId, withTab } from '../../model/tabs'
import { projectHref } from '../../utils/hrefs'
import { useNow } from '../../utils/time'
import { GroupHeading } from './column'
import { MessageChoices, useChoiceSending } from './message-choices'
import { MessageRow, type Place, type Source } from './message-row'
import { usePeek } from './peek'
import { fileTabId, GOALS_TAB } from './tab-kinds'

const basename = (path: string) => path.split('/').filter(Boolean).pop() ?? path

const agentName = (kind: string) => AGENT_NAMES[kind] ?? kind

/** Where what the messages name leads to, on each machine; worked out once for all of them. */
function usePlaces(posted: Posted[]) {
  const t = useI18n()
  const { pathname } = useLocation()
  const running = useRunningSession()
  const roles = useRunningRoles()
  const projects = useProjects()
  const shelves = useGoalShelves()
  const { open: peekAt } = usePeek()
  const machines = new Map(posted.map(p => [p.mid, p.name]))

  const projectName = (p: (typeof projects)[number]) => (p.configured ? p.name : p.display)
  const tasksOf = (mid: string) => shelves.find(s => s.mid === mid)?.book.tasks ?? []

  /** A session: looked at while it runs; else its record, in the project `dir` is in. */
  const session = (mid: string, agent: string, id: string, label: string, dir: string | undefined) => {
    const at = dir ? projectHolding(projects, mid, dir) : undefined
    const placed = running(mid, agent, id)
    const where = [at && projectName(at.project), machines.size > 1 ? machines.get(mid) : undefined]
      .filter(Boolean)
      .join(' · ')
    if (placed)
      return {
        label,
        where,
        gone: false,
        title: t('tasks.peek', { name: label }),
        onPeek: () => peekAt(placed),
      }
    if (!at) return { label, where, gone: true }
    const to = { pathname: projectHref(at.project.key), search: withTab('', closedTabId(mid, agent, id)) }
    return { label, where, gone: true, title: t('messages.ended'), to }
  }

  /** A file, opened in a tab in the project it is under; a project, gone to. */
  const path = (mid: string, link: Extract<Link, { path: string }>): Place => {
    const at = projectHolding(projects, mid, link.path)
    const label = link.kind === 'file' || !at ? basename(link.path) : projectName(at.project)
    if (!at) return { label, title: link.path }
    const page = projectHref(at.project.key)
    const to =
      link.kind === 'file' ? { pathname: page, search: withTab('', fileTabId(at.project.key, at.rel)) } : page
    return { label, title: link.path, to }
  }

  return {
    peekAt,
    tasksOf,
    source: (mid: string, { from }: Message): Source | undefined =>
      from && {
        ...session(mid, from.agent, from.session, from.role ?? agentName(from.agent), from.dir),
        plain: !from.role,
      },
    /** A role, looked at while an agent runs it. */
    role: (mid: string, role: string): Place => {
      const placed = roles.get(roleKey(mid, role))
      if (!placed) return { label: role }
      return { label: role, title: t('tasks.peek', { name: role }), onPeek: () => peekAt(placed) }
    },
    /** What a message links to, unless that is its own session. */
    link: (mid: string, { link: text, from }: Message): Place | undefined => {
      const link = text ? parseLink(text) : undefined
      if (link?.kind !== 'session') return link && path(mid, link)
      if (from && link.agent === from.agent && link.id === from.session) return undefined
      const { where, gone: _, ...place } = session(mid, link.agent, link.id, agentName(link.agent), from?.dir)
      return { ...place, label: where ? `${place.label} ${where}` : place.label }
    },
    /** A task: opened again, the All tasks tab is shown where it stands, with this one picked. */
    task: (mid: string, id: number): Place => {
      const task = tasksOf(mid).find(x => x.id === id)
      if (!task) return { label: `T${id}` }
      const label = `T${id} ${task.title}`
      const to = { pathname, search: withTab('', GOALS_TAB) }
      return { label, title: label, to, onGo: () => setTaskPick({ mid, id }) }
    },
  }
}

type ItemProps = { posted: Posted; places: ReturnType<typeof usePlaces>; now: number }

function Item({ posted: { mid, message }, places, now }: ItemProps) {
  const eff = effectiveChoices(message, places.tasksOf(mid))
  const sending = useChoiceSending(mid, eff)
  // The choice picked, to be sent; no more so once the agent offers others.
  const [chosen, setChoice] = useState<string>()
  const choice = eff.choices.find(c => c.label === chosen)?.label
  const source = places.source(mid, message)
  const link = places.link(mid, message)
  const whoOf = (role: string) => {
    const place = places.role(mid, role)
    return !place.onPeek && source && message.from?.role === role ? source : place
  }
  const settled = sending.sending || sending.pickedText !== undefined
  const panel = eff.source !== 'none' && (settled || choice !== undefined)
  return (
    <MessageRow
      message={message}
      source={source}
      whoOf={whoOf}
      places={[
        ...(link ? [{ key: 'link', ...link }] : []),
        ...(message.task ? [{ key: 'task', ...places.task(mid, message.task) }] : []),
      ]}
      options={panel ? [] : eff.choices.map(c => c.label)}
      onChoose={label => flushSync(() => setChoice(label))}
      choices={
        panel ? (
          <MessageChoices mid={mid} eff={eff} state={sending} initial={choice} onPeekAgent={places.peekAt} />
        ) : null
      }
      onCancel={settled ? undefined : () => flushSync(() => setChoice(undefined))}
      now={now}
    />
  )
}

export function MessagesView() {
  const t = useI18n()
  const now = useNow()
  const posted = useMessageFeed()
  const places = usePlaces(posted)

  if (!posted.length) return <p className="m-0 px-3.5 py-3 text-[13px] text-muted">{t('messages.none')}</p>

  const groups = [
    { label: t('mobile.forYou'), tone: 'warn' as const, items: posted.filter(p => asksYou(p.message)) },
    { label: t('mobile.recent'), tone: 'muted' as const, items: posted.filter(p => !asksYou(p.message)) },
  ]
  return (
    // What is scrolled to stops under the heading that stays, 30px high.
    <div className="min-h-0 flex-1 scroll-pt-[30px] overflow-auto pb-3.5">
      {groups
        .filter(g => g.items.length)
        .map(({ label, tone, items }) => (
          <section key={tone} className="border-line not-first-of-type:border-t">
            <GroupHeading label={label} count={items.length} tone={tone} sticky />
            {items.map(p => (
              <Item key={`${p.mid}:${p.message.id}`} posted={p} places={places} now={now} />
            ))}
          </section>
        ))}
    </div>
  )
}
