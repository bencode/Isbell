// The choices of a message, its own or its task's: what was sent of them, kept while the message is
// closed, and the panel that sends one, there only while it is opened.

import { useState } from 'react'
import { ChoiceList } from '../../components/choice-list'
import { clearPicked, markPicked, useChoiceDispatch, usePickedChoice } from '../../core/choices'
import { errorText, useI18n } from '../../core/i18n'
import { useMachineSkills } from '../../core/skills'
import { useProjects } from '../../core/space'
import {
  type Choice,
  choiceScopeKey,
  choicesFingerprint,
  type EffectiveChoices,
  messageChoicePrompt,
  type TargetCandidate,
  taskChoicePrompt,
} from '../../model/choices'
import { projectHolding } from '../../model/files/worktrees'
import type { Placed } from '../../model/projects'
import { skillsForDispatch } from '../../model/skills'

type Offered = Exclude<EffectiveChoices, { source: 'none' }>

const scopeOf = (mid: string, eff: Offered) =>
  eff.source === 'task'
    ? choiceScopeKey(mid, 'task', eff.task.id)
    : choiceScopeKey(mid, 'message', eff.message.id)

/** Where sending one of these choices stands. */
export function useChoiceSending(mid: string, eff: EffectiveChoices) {
  const t = useI18n()
  const scopeKey = eff.source === 'none' ? undefined : scopeOf(mid, eff)
  const fingerprint = choicesFingerprint(eff.choices)
  const picked = usePickedChoice(scopeKey, fingerprint)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string>()
  return {
    /** What was sent, in words, until the agent offers others. */
    pickedText: picked && t('choices.picked', { choice: picked.choiceLabel, name: picked.targetLabel }),
    sending,
    error,
    /** Runs `send`, which sends `choice` to `target`; whether it got there. */
    submit: async (target: TargetCandidate, choice: Choice, send: () => Promise<void>) => {
      if (!scopeKey || sending) return false
      setSending(true)
      setError(undefined)
      try {
        await send()
        markPicked(scopeKey, { fingerprint, choiceLabel: choice.label, targetLabel: target.label })
        return true
      } catch (err) {
        setError(errorText(t, err))
        return false
      } finally {
        setSending(false)
      }
    },
    reset: () => scopeKey && clearPicked(scopeKey),
  }
}
export type ChoiceSending = ReturnType<typeof useChoiceSending>

type Props = {
  mid: string
  eff: Offered
  state: ChoiceSending
  /** The label of the choice it was opened from. */
  initial?: string | undefined
  onPeekAgent: (placed: Placed) => void
}

export function MessageChoices({ mid, eff, state, initial, onPeekAgent }: Props) {
  const t = useI18n()
  const projects = useProjects()
  const dispatch = useChoiceDispatch()
  const [pickedTarget, setPickedTarget] = useState<string>()
  const targets = dispatch.candidates(mid)
  const defaultTarget =
    eff.source === 'task'
      ? dispatch.defaultForTask(mid, eff.task)
      : dispatch.defaultForMessage(mid, eff.message)
  const target = targets.find(c => c.key === pickedTarget) ?? defaultTarget
  const project =
    eff.source === 'task'
      ? eff.task.project
      : eff.message.from?.dir
        ? projectHolding(projects, mid, eff.message.from.dir)?.project.path
        : undefined
  const { skills, status: skillsStatus } = useMachineSkills(mid, project ? [project] : [])

  const onPick = async (choice: Choice | null, note: string, selectedSkills: string[]) => {
    if (!choice || !target) return
    const text =
      eff.source === 'task'
        ? taskChoicePrompt(eff.task, choice, note, selectedSkills)
        : messageChoicePrompt(eff.message, choice, note, selectedSkills)
    if (await state.submit(target, choice, () => dispatch.send(target, text))) onPeekAgent(target.placed)
  }

  return (
    <ChoiceList
      choices={eff.choices}
      initialLabel={initial}
      targets={targets}
      selectedKey={target?.key}
      onSelectTarget={setPickedTarget}
      onPick={(choice, note, pickedSkills) => void onPick(choice, note, pickedSkills)}
      pickedText={state.pickedText}
      onResetPicked={state.reset}
      sending={state.sending}
      error={state.error}
      compact
      availableSkills={skillsForDispatch(skills, project)}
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
