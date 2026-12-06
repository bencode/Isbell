// The right column's Messages, from each machine's messages book: one list, questions, then warnings,
// then the rest, each the latest active first, a reply bringing its message up. A message opens in
// place; at its foot, who sent it (looked at while it runs, its record opened once it ended), what it
// links to and the task it is about, with the machine once more than one has messages.

import { useState } from 'react'
import { ChoiceList } from '../../components/choice-list'
import { useGoalShelves, useMessageFeed, useRunningSession } from '../../core/books'
import { clearPicked, markPicked, useChoiceDispatch, usePickedChoice } from '../../core/choices'
import { errorText, useI18n } from '../../core/i18n'
import { useMachineSkills } from '../../core/skills'
import { useProjects } from '../../core/space'
import { AGENT_NAMES } from '../../features/session/session-row'
import {
  type Choice,
  choiceScopeKey,
  choicesFingerprint,
  type EffectiveChoices,
  effectiveChoices,
  messageChoicePrompt,
  taskChoicePrompt,
} from '../../model/choices'
import { projectHolding } from '../../model/files/worktrees'
import { asksYou, type Link, parseLink } from '../../model/messages'
import type { Placed } from '../../model/projects'
import { skillsForDispatch } from '../../model/skills'
import { closedTabId, withTab } from '../../model/tabs'
import { projectHref } from '../../utils/hrefs'
import { useNow } from '../../utils/time'
import { MessageRow, type Tag } from './message-row'
import { usePeek } from './peek'
import { fileTabId } from './tab-kinds'

function MessageChoices({
  mid,
  eff,
  onPeekAgent,
}: {
  mid: string
  eff: Exclude<EffectiveChoices, { source: 'none' }>
  onPeekAgent: (placed: Placed) => void
}) {
  const t = useI18n()
  const projects = useProjects()
  const dispatch = useChoiceDispatch()
  const scopeKey =
    eff.source === 'task'
      ? choiceScopeKey(mid, 'task', eff.task.id)
      : choiceScopeKey(mid, 'message', eff.message.id)
  const fingerprint = choicesFingerprint(eff.choices)
  const picked = usePickedChoice(scopeKey, fingerprint)
  const [pickedTarget, setPickedTarget] = useState<string>()
  const [sending, setSending] = useState(false)
  const [sendError, setSendError] = useState<string>()
  const targets = dispatch.candidates(mid)
  const defaultTarget =
    eff.source === 'task'
      ? dispatch.defaultForTask(mid, eff.task)
      : dispatch.defaultForMessage(mid, eff.message)
  const activeTarget = targets.find(c => c.key === pickedTarget) ?? defaultTarget
  const project =
    eff.source === 'task'
      ? eff.task.project
      : eff.message.from?.dir
        ? projectHolding(projects, mid, eff.message.from.dir)?.project.path
        : undefined
  const { skills, status: skillsStatus } = useMachineSkills(mid, project ? [project] : [])
  const availableSkills = skillsForDispatch(skills, project)

  const onPick = async (choice: Choice | null, note: string, selectedSkills: string[]) => {
    if (!choice || !activeTarget || sending) return
    setSending(true)
    setSendError(undefined)
    const text =
      eff.source === 'task'
        ? taskChoicePrompt(eff.task, choice, note, selectedSkills)
        : messageChoicePrompt(eff.message, choice, note, selectedSkills)
    try {
      await dispatch.send(activeTarget, text)
      markPicked(scopeKey, {
        fingerprint,
        choiceLabel: choice.label,
        targetLabel: activeTarget.label,
      })
      setSending(false)
      onPeekAgent(activeTarget.placed)
    } catch (err) {
      setSendError(errorText(t, err))
      setSending(false)
    }
  }

  return (
    <ChoiceList
      choices={eff.choices}
      targets={targets}
      selectedKey={activeTarget?.key}
      onSelectTarget={setPickedTarget}
      onPick={(choice, note, pickedSkills) => void onPick(choice, note, pickedSkills)}
      pickedText={
        picked ? t('choices.picked', { choice: picked.choiceLabel, name: picked.targetLabel }) : undefined
      }
      onResetPicked={() => clearPicked(scopeKey)}
      sending={sending}
      error={sendError}
      compact
      availableSkills={availableSkills}
      skillsReady={skillsStatus === 'ready'}
      skillLabels={{
        add: t('skills.add'),
        search: t('skills.search'),
        project: t('skills.project'),
        global: t('skills.global'),
        noMatch: t('skills.noMatch'),
        remove: name => t('skills.remove', { name }),
        recommended: t('skills.recommended'),
        sheetTitle: t('skills.sheetTitle'),
        done: t('skills.done'),
      }}
      labels={{
        sendTo: t('choices.sendTo'),
        noTarget: t('choices.noTarget'),
        notePlaceholder: t('choices.note'),
        sending: t('choices.sending'),
        lead: t('mobile.lead'),
        chooseAgain: t('choices.chooseAgain'),
        send: t('choices.send'),
        sendAction: (name, choice) => t('choices.sendAction', { name, choice }),
        suggested: t('choices.suggested'),
        skillsHeading: t('choices.skillsHeading'),
        restoreRecommended: t('choices.restoreRecommended'),
        missingSkills: names => t('choices.missingSkills', { names }),
      }}
    />
  )
}

const basename = (path: string) => path.split('/').filter(Boolean).pop() ?? path

export function MessagesView() {
  const t = useI18n()
  const now = useNow()
  const posted = useMessageFeed()
  const running = useRunningSession()
  const projects = useProjects()
  const shelves = useGoalShelves()
  const { open: peekAt } = usePeek()
  // The message opened, by its machine and number.
  const [opened, setOpened] = useState<string | null>(null)

  if (!posted.length) return <p className="m-0 px-3.5 py-2 text-xs text-muted">{t('messages.none')}</p>

  const named = new Set(posted.map(p => p.mid)).size > 1
  const forYou = posted.filter(({ message }) => asksYou(message)).length
  const projectAt = (mid: string, path: string) => projectHolding(projects, mid, path)
  const projectName = (p: (typeof projects)[number]) => (p.configured ? p.name : p.display)
  /** A session: looked at while it runs; else its record, in the project `dir` is in. */
  const sessionTag = (mid: string, agent: string, id: string, who: string, dir: string | undefined) => {
    const at = dir ? projectAt(mid, dir) : undefined
    const placed = running(mid, agent, id)
    const where = [at && projectName(at.project), named ? posted.find(p => p.mid === mid)?.name : undefined]
      .filter(Boolean)
      .join(' · ')
    const label = (
      <>
        <b className="font-semibold">{who}</b>
        {where ? ` ${where}` : ''}
      </>
    )
    const key = `session:${agent}:${id}`
    if (placed) return { key, label, title: t('tasks.peek', { name: who }), onPeek: () => peekAt(placed) }
    const to = at && {
      pathname: projectHref(at.project.key),
      search: withTab('', closedTabId(mid, agent, id)),
    }
    return { key, label, tone: 'gone', ...(to ? { to, title: t('messages.ended') } : {}) } satisfies Tag
  }
  /** A file, opened in a tab in the project it is under; a project, gone to. */
  const pathTag = (mid: string, link: Extract<Link, { path: string }>): Tag => {
    const at = projectAt(mid, link.path)
    const label = link.kind === 'file' || !at ? basename(link.path) : projectName(at.project)
    if (!at) return { key: 'link', label, title: link.path }
    const page = projectHref(at.project.key)
    const to =
      link.kind === 'file' ? { pathname: page, search: withTab('', fileTabId(at.project.key, at.rel)) } : page
    return { key: 'link', label, title: link.path, to }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-auto px-2 pt-1.5 pb-3.5">
      <p className="m-0 px-1 pb-1.5 text-xs text-muted">
        {t('messages.summary', { forYou, n: posted.length })}
      </p>
      {posted.map(({ mid, message }) => {
        const key = `${mid}:${message.id}`
        const from = message.from
        const link = message.link ? parseLink(message.link) : undefined
        const own = link?.kind === 'session' && from && link.agent === from.agent && link.id === from.session
        const shelfTasks = shelves.find(s => s.mid === mid)?.book.tasks ?? []
        const task = message.task ? shelfTasks.find(x => x.id === message.task) : undefined
        const eff = effectiveChoices(message, shelfTasks)
        const tags: Tag[] = [
          ...(from
            ? [
                sessionTag(
                  mid,
                  from.agent,
                  from.session,
                  from.role ?? AGENT_NAMES[from.agent] ?? from.agent,
                  from.dir,
                ),
              ]
            : []),
          ...(link && !own
            ? [
                link.kind === 'session'
                  ? sessionTag(mid, link.agent, link.id, AGENT_NAMES[link.agent] ?? link.agent, from?.dir)
                  : pathTag(mid, link),
              ]
            : []),
          ...(message.task
            ? [
                {
                  key: 'task',
                  label: task ? `T${task.id} ${task.title}` : `T${message.task}`,
                  tone: 'task',
                } satisfies Tag,
              ]
            : []),
        ]
        return (
          <MessageRow
            key={key}
            message={message}
            tags={tags}
            choices={
              eff.source !== 'none' ? <MessageChoices mid={mid} eff={eff} onPeekAgent={peekAt} /> : undefined
            }
            open={opened === key}
            onToggle={() => setOpened(was => (was === key ? null : key))}
            now={now}
          />
        )
      })}
    </div>
  )
}
