// The right column's Messages, from each machine's messages book: those that wait on the user, then the
// rest, each the latest active first, a reply bringing its message up. One opens in place, at a time,
// and stays where it was clicked. Its sender is looked at while it runs, its record opened once it
// ended; its task opens in All tasks.

import { useRef, useState } from 'react'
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
import { GroupHeading, HEADING } from './column'
import { MessageChoices, useChoiceSending } from './message-choices'
import { MessageRow, type Place, type Source } from './message-row'
import { usePeek } from './peek'
import { fileTabId, GOALS_TAB } from './tab-kinds'

const basename = (path: string) => path.split('/').filter(Boolean).pop() ?? path

const agentName = (kind: string) => AGENT_NAMES[kind] ?? kind

const keyOf = ({ mid, message }: Posted) => `${mid}:${message.id}`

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

type ItemProps = {
  posted: Posted
  places: ReturnType<typeof usePlaces>
  open: boolean
  /** The choice it was opened from. */
  choice: string | undefined
  /** Opens it, or closes it; opened from a choice, with that one selected. */
  onToggle: (choice?: string) => void
  now: number
}

function Item({ posted, places, open, choice, onToggle, now }: ItemProps) {
  const { mid, message } = posted
  const eff = effectiveChoices(message, places.tasksOf(mid))
  const sending = useChoiceSending(mid, eff)
  const source = places.source(mid, message)
  const link = places.link(mid, message)
  const whoOf = (role: string) => {
    const place = places.role(mid, role)
    return !place.onPeek && source && message.from?.role === role ? source : place
  }
  return (
    <MessageRow
      id={keyOf(posted)}
      message={message}
      source={source}
      whoOf={whoOf}
      places={[
        ...(link ? [{ key: 'link', ...link }] : []),
        ...(message.task ? [{ key: 'task', ...places.task(mid, message.task) }] : []),
      ]}
      picked={sending.pickedText}
      options={sending.pickedText || sending.sending ? [] : eff.choices.map(c => c.label)}
      onChoose={onToggle}
      choices={
        open && eff.source !== 'none' ? (
          <MessageChoices mid={mid} eff={eff} state={sending} initial={choice} onPeekAgent={places.peekAt} />
        ) : null
      }
      open={open}
      onToggle={() => onToggle()}
      now={now}
    />
  )
}

export function MessagesView() {
  const t = useI18n()
  const now = useNow()
  const posted = useMessageFeed()
  const places = usePlaces(posted)
  const list = useRef<HTMLDivElement>(null)
  // The message opened, and the choice it was opened from.
  const [opened, setOpened] = useState<{ key: string; choice?: string | undefined } | null>(null)

  if (!posted.length) return <p className="m-0 px-3.5 py-3 text-[13px] text-muted">{t('messages.none')}</p>

  // Another one, above, may close as this one opens: the list scrolls by as much, for this one to stay.
  const toggle = (key: string, choice?: string) => {
    const box = list.current
    const row = box?.querySelector<HTMLElement>(`[data-message="${CSS.escape(key)}"]`)
    if (!box || !row) return
    const top = () => row.getBoundingClientRect().top
    const was = top()
    box.style.overflowAnchor = 'none'
    flushSync(() => setOpened(now => (now?.key === key ? null : { key, choice })))
    box.scrollTop += top() - was
    const under = box.getBoundingClientRect().top + HEADING - top()
    if (under > 0) box.scrollTop -= under
    requestAnimationFrame(() => {
      box.style.overflowAnchor = ''
    })
    if (choice === undefined) return
    const radio = row.querySelector<HTMLInputElement>('input:checked')
    radio?.focus({ preventScroll: true })
    radio?.closest('label')?.scrollIntoView({ block: 'nearest' })
  }

  const groups = [
    { label: t('mobile.forYou'), tone: 'warn' as const, items: posted.filter(p => asksYou(p.message)) },
    { label: t('mobile.recent'), tone: 'muted' as const, items: posted.filter(p => !asksYou(p.message)) },
  ]
  return (
    <div ref={list} className="@container min-h-0 flex-1 scroll-pt-[30px] overflow-auto pb-3.5">
      {groups
        .filter(g => g.items.length)
        .map(({ label, tone, items }) => (
          <section key={tone} className="border-line not-first-of-type:border-t">
            <GroupHeading label={label} count={items.length} tone={tone} sticky />
            {items.map(p => {
              const key = keyOf(p)
              const open = opened?.key === key
              return (
                <Item
                  key={key}
                  posted={p}
                  places={places}
                  open={open}
                  choice={open ? opened.choice : undefined}
                  onToggle={choice => toggle(key, choice)}
                  now={now}
                />
              )
            })}
          </section>
        ))}
    </div>
  )
}
