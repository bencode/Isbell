// A message on a phone, as the inbox and a task list it, laid out as on a computer: its title, number
// and when it was last active; the start of its text and of its latest reply; its choices; and who sent
// it, from where, with the file and the task it is about. One button opens the whole text and every
// reply. The whole of the row opens the session that sent it, the message pinned over its chat, or the
// record of that session once it ended; what is tapped for itself lies above that link.

import { type ReactNode, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { Link, useNavigate } from 'react-router'
import { ChoiceList } from '../../../components/choice-list'
import { type Posted, useRunningSession } from '../../../core/books'
import { useBooks } from '../../../core/books-store'
import { clearPicked, markPicked, useChoiceDispatch, usePickedChoice } from '../../../core/choices'
import { errorText, useI18n } from '../../../core/i18n'
import { useMachineSkills } from '../../../core/skills'
import { useProjects } from '../../../core/space'
import { AGENT_NAMES } from '../../../features/session/session-row'
import {
  type Choice,
  choiceScopeKey,
  choicesFingerprint,
  effectiveChoices,
  messageChoicePrompt,
  taskChoicePrompt,
} from '../../../model/choices'
import { projectHolding } from '../../../model/files/worktrees'
import { lastActive, type Message, type MessageKind, parseLink } from '../../../model/messages'
import type { Placed } from '../../../model/projects'
import { skillsForDispatch } from '../../../model/skills'
import { endedHref, projectFilesHref, sessionHref } from '../../../utils/hrefs'
import { since } from '../../../utils/time'
import { Owner, taskHref } from '../tasks/parts'
import { PIN } from './pinned'

const KINDS: Readonly<Record<MessageKind, { glyph: string; tone: string }>> = {
  ask: { glyph: '?', tone: 'bg-warn/15 text-warn' },
  warn: { glyph: '!', tone: 'bg-danger/15 text-danger' },
  done: { glyph: '✓', tone: 'bg-ok/15 text-ok' },
  info: { glyph: 'i', tone: 'bg-raised-2 text-faint' },
}

/** The agent running the session that sent a message, and where the message opens: that session,
 * the message pinned in it; else its record; nowhere without a sender. */
function useSender(): (mid: string, message: Message) => { placed?: Placed; to?: string } {
  const running = useRunningSession()
  const projects = useProjects()
  return (mid, { id, from }) => {
    if (!from) return {}
    const placed = running(mid, from.agent, from.session)
    if (placed) return { placed, to: `${sessionHref(mid, placed.session.paneId)}?${PIN}=${id}` }
    const at = projectHolding(projects, mid, from.dir)
    return at ? { to: endedHref(at.project.key, from.agent, from.session) } : {}
  }
}

const BODY = 'm-0 text-[12.5px] leading-[18px] whitespace-pre-line text-muted [overflow-wrap:anywhere]'
/** Tapped above the link that covers the row, and around its words too: they are small. */
const TAPPED =
  "relative z-[1] before:absolute before:-inset-x-1 before:-inset-y-2.5 before:content-[''] active:opacity-60"
/** Where the last line is too narrow, cut before the sender's name is. */
const GIVES = 'min-w-0 shrink-[9999]'
const FAINT = 'flex-none font-mono text-[11px] font-normal text-faint'

/** What a message is about: a link where it leads somewhere, else its words. */
function About({ to, children }: { to: string | undefined; children: ReactNode }) {
  return to ? (
    <Link to={to} className={`${TAPPED} ${GIVES} inline-flex text-accent no-underline`}>
      <span className="truncate">{children}</span>
    </Link>
  ) : (
    <span className={`${GIVES} truncate`}>{children}</span>
  )
}

type Props = {
  posted: Posted
  /** Whether to say which machine it is on, as when there are more than one. */
  named: boolean
  now: number
  /** Listed on its task's page, which shows the task, its project and its files already. */
  onTask?: boolean
}

export function MessageRow({ posted, named, now, onTask = false }: Props) {
  const t = useI18n()
  const navigate = useNavigate()
  const projects = useProjects()
  const { mid, name, message } = posted
  const { placed, to } = useSender()(mid, message)
  const tasks = useBooks()[mid]?.goals?.tasks ?? []
  const eff = onTask ? ({ source: 'none', choices: [] } as const) : effectiveChoices(message, tasks)
  const scopeKey =
    eff.source === 'task'
      ? choiceScopeKey(mid, 'task', eff.task.id)
      : eff.source === 'message'
        ? choiceScopeKey(mid, 'message', eff.message.id)
        : undefined
  const fingerprint = choicesFingerprint(eff.choices)
  const picked = usePickedChoice(scopeKey, fingerprint)
  const dispatch = useChoiceDispatch()
  const [pickedTarget, setPickedTarget] = useState<string>()
  const [sending, setSending] = useState(false)
  const [sendError, setSendError] = useState<string>()
  const targets = eff.source === 'none' ? [] : dispatch.candidates(mid)
  const defaultTarget =
    eff.source === 'task'
      ? dispatch.defaultForTask(mid, eff.task)
      : eff.source === 'message'
        ? dispatch.defaultForMessage(mid, eff.message)
        : undefined
  const activeTarget = targets.find(c => c.key === pickedTarget) ?? defaultTarget
  const project =
    eff.source === 'task'
      ? eff.task.project
      : eff.source === 'message' && eff.message.from?.dir
        ? projectHolding(projects, mid, eff.message.from.dir)?.project.path
        : undefined
  const { skills, status: skillsStatus } = useMachineSkills(
    mid,
    project ? [project] : [],
    eff.source !== 'none',
  )
  const availableSkills = skillsForDispatch(skills, project)
  const onPick = async (choice: Choice | null, note: string, selectedSkills: string[]) => {
    if (!choice || !activeTarget || sending || eff.source === 'none') return
    setSending(true)
    setSendError(undefined)
    const text =
      eff.source === 'task'
        ? taskChoicePrompt(eff.task, choice, note, selectedSkills)
        : messageChoicePrompt(eff.message, choice, note, selectedSkills)
    try {
      await dispatch.send(activeTarget, text)
      if (scopeKey) {
        markPicked(scopeKey, {
          fingerprint,
          choiceLabel: choice.label,
          targetLabel: activeTarget.label,
        })
      }
      setSending(false)
      navigate(`${sessionHref(mid, activeTarget.placed.session.paneId)}?${PIN}=${message.id}`)
    } catch (err) {
      setSendError(errorText(t, err))
      setSending(false)
    }
  }
  const kind = KINDS[message.kind]
  const { id, title, text, replies, from } = message
  const row = useRef<HTMLElement>(null)
  const said = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [cut, setCut] = useState(false)
  const earlier = replies.length - 1
  const latest = replies.at(-1)?.text
  // biome-ignore lint/correctness/useExhaustiveDependencies: another text, cut as the last was, is as high
  useLayoutEffect(() => {
    const el = said.current
    // Its button is there without measuring.
    if (!el || open || earlier > 0) return
    const measure = () => setCut([...el.querySelectorAll('p')].some(p => p.scrollHeight > p.clientHeight))
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [open, earlier, text, latest])
  const toggle = () => {
    flushSync(() => setOpen(was => !was))
    // Closed again, its start may be out of sight, above.
    if (open) row.current?.scrollIntoView({ block: 'nearest' })
  }
  const who = from && (from.role ?? AGENT_NAMES[from.agent] ?? from.agent)
  const home = from && !onTask ? projectHolding(projects, mid, from.dir)?.project : undefined
  const where = [home && (home.configured ? home.name : home.display), named ? name : undefined]
    .filter(Boolean)
    .join(' · ')
  const link = message.link && !onTask ? parseLink(message.link) : undefined
  const file = link?.kind === 'file' ? link.path : undefined
  const fileAt = file ? projectHolding(projects, mid, file) : undefined
  const about = onTask ? undefined : message.task
  const task = tasks.find(x => x.id === about)
  // The row's own link, over all of it.
  const titled = (label: string, look: string) =>
    to ? (
      <Link to={to} className={`${look} no-underline after:absolute after:inset-0 after:content-['']`}>
        {label}
      </Link>
    ) : (
      <span className={look}>{label}</span>
    )
  return (
    <article
      ref={row}
      className={`relative flex scroll-mt-[calc(env(safe-area-inset-top)+60px)] gap-2.5 px-3 py-2.5 ${to ? 'active:bg-press' : ''}`}
    >
      <span
        aria-hidden
        className={`mt-px grid size-5 flex-none place-items-center rounded-full text-[11px] font-bold ${kind.tone}`}
      >
        {kind.glyph}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="flex items-baseline gap-2">
          <div className="min-w-0 flex-1 leading-snug">
            {title ? (
              <>
                {titled(title, 'text-[14px] font-semibold text-text [overflow-wrap:anywhere]')}{' '}
                <span className={FAINT}>M{id}</span>
              </>
            ) : (
              titled(`M${id}`, FAINT)
            )}
          </div>
          <span className={FAINT}>{since(lastActive(message), now, t.locale)}</span>
        </div>
        {text || replies.length ? (
          <div ref={said} className="flex flex-col gap-1">
            {text ? <p className={`${BODY} ${open ? '' : 'line-clamp-2'}`}>{text}</p> : null}
            {(open ? replies : replies.slice(-1)).map(r => (
              <div key={`${r.time}:${r.text}`} className="border-l-2 border-line-strong pl-2">
                <p className={`${BODY} ${open ? '' : 'line-clamp-1'}`}>
                  {r.role ? <b className="mr-1.5 font-medium text-text">{r.role}</b> : null}
                  {r.text}
                  {open ? <span className={`${FAINT} ml-1.5`}>{since(r.time, now, t.locale)}</span> : null}
                </p>
              </div>
            ))}
          </div>
        ) : null}
        {eff.source !== 'none' ? (
          <div className="mt-1.5">
            <ChoiceList
              choices={eff.choices}
              targets={targets}
              selectedKey={activeTarget?.key}
              currentProject={project}
              onSelectTarget={setPickedTarget}
              onPick={(choice, note, pickedSkills) => void onPick(choice, note, pickedSkills)}
              pickedText={
                picked
                  ? t('choices.picked', { choice: picked.choiceLabel, name: picked.targetLabel })
                  : undefined
              }
              onResetPicked={scopeKey ? () => clearPicked(scopeKey) : undefined}
              sending={sending}
              error={sendError}
              compact
              availableSkills={availableSkills}
              skillsReady={skillsStatus === 'ready'}
              pickerPresentation="sheet"
              skillLabels={{
                add: t('skills.add'),
                search: t('skills.search'),
                project: t('skills.project'),
                global: t('skills.global'),
                noMatch: t('skills.noMatch'),
                remove: skillName => t('skills.remove', { name: skillName }),
                recommended: t('skills.recommended'),
                sheetTitle: t('skills.sheetTitle'),
                done: t('skills.done'),
              }}
              labels={{
                sendTo: t('choices.sendTo'),
                filterPlaceholder: t('choices.filter'),
                clearFilter: t('choices.clearFilter'),
                noMatch: t('choices.noMatch'),
                cancel: t('cancel'),
                expandTeam: leadName => t('choices.expandTeam', { name: leadName }),
                collapseTeam: leadName => t('choices.collapseTeam', { name: leadName }),
                noTarget: t('choices.noTarget'),
                notePlaceholder: t('choices.note'),
                sending: t('choices.sending'),
                chooseAgain: t('choices.chooseAgain'),
                send: t('choices.send'),
                sendAction: (targetName, choice) => t('choices.sendAction', { name: targetName, choice }),
                suggested: t('choices.suggested'),
                skillsHeading: t('choices.skillsHeading'),
                restoreRecommended: t('choices.restoreRecommended'),
                missingSkills: names => t('choices.missingSkills', { names }),
              }}
            />
          </div>
        ) : null}
        <div className="mt-0.5 flex min-w-0 items-center gap-x-2.5 text-[11.5px] leading-[18px] text-faint">
          {who ? (
            <span className="flex min-w-0">
              <Owner name={who} agent={placed} />
            </span>
          ) : null}
          {where ? <span className={`${GIVES} truncate`}>{where}</span> : null}
          {file ? (
            <About to={fileAt && projectFilesHref(fileAt.project.key, fileAt.rel)}>
              {file.split('/').filter(Boolean).pop()}
            </About>
          ) : null}
          {about ? (
            <span className="flex flex-none">
              <About to={task && taskHref(mid, about)}>T{about}</About>
            </span>
          ) : null}
          {open || earlier > 0 || cut ? (
            <button
              type="button"
              aria-expanded={open}
              onClick={toggle}
              className={`${TAPPED} ml-auto flex-none cursor-pointer border-0 bg-transparent p-0 text-[12px] leading-[18px] text-accent`}
            >
              {open
                ? t('messages.showLess')
                : earlier > 0
                  ? t('messages.openWith', { n: earlier })
                  : t('messages.open')}
            </button>
          ) : null}
        </div>
      </div>
    </article>
  )
}
