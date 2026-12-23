// What to do next with a task not ended: its choices, or handing it to an agent, sent to the agent
// picked, with a note and skills. The only thing a task's views let one do.

import { useState } from 'react'
import { ChoiceList } from '../../components/choice-list'
import { clearPicked, markPicked, useChoiceDispatch, usePickedChoice } from '../../core/choices'
import { errorText, useI18n } from '../../core/i18n'
import { useMachineSkills } from '../../core/skills'
import {
  type Choice,
  choiceScopeKey,
  choicesFingerprint,
  taskChoicePrompt,
  taskWorkPrompt,
} from '../../model/choices'
import { ended, type Task } from '../../model/goals'
import type { Placed } from '../../model/projects'
import { skillsForDispatch } from '../../model/skills'

export function NextStep({
  mid,
  task,
  onSent,
  compact = false,
  sheet = false,
}: {
  mid: string
  task: Task
  /** Told the agent it was sent to, once it was. */
  onSent: (placed: Placed) => void
  compact?: boolean
  /** Agents and skills are picked from a sheet at the foot of the screen, as on a phone. */
  sheet?: boolean
}) {
  const t = useI18n()
  const dispatch = useChoiceDispatch()
  const scopeKey = choiceScopeKey(mid, 'task', task.id)
  const fingerprint = choicesFingerprint(task.choices)
  const picked = usePickedChoice(scopeKey, fingerprint)
  const [pickedTarget, setPickedTarget] = useState<string>()
  const [sending, setSending] = useState(false)
  const [sendError, setSendError] = useState<string>()

  const targets = ended(task.state) ? [] : dispatch.candidates(mid)
  const defaultTarget = ended(task.state) ? undefined : dispatch.defaultForTask(mid, task)
  const activeTarget = targets.find(c => c.key === pickedTarget) ?? defaultTarget
  const { skills, status: skillsStatus } = useMachineSkills(
    mid,
    task.project ? [task.project] : [],
    !ended(task.state),
  )
  const availableSkills = skillsForDispatch(skills, task.project)

  const onPick = async (choice: Choice | null, note: string, selectedSkills: string[]) => {
    if (!activeTarget || sending) return
    setSending(true)
    setSendError(undefined)
    const text = choice
      ? taskChoicePrompt(task, choice, note, selectedSkills)
      : taskWorkPrompt(task, note, selectedSkills)
    try {
      await dispatch.send(activeTarget, text)
      markPicked(scopeKey, {
        fingerprint,
        choiceLabel: choice ? choice.label : t('choices.workOn'),
        targetLabel: activeTarget.label,
      })
      setSending(false)
      onSent(activeTarget.placed)
    } catch (err) {
      setSendError(errorText(t, err))
      setSending(false)
    }
  }

  return (
    <ChoiceList
      choices={task.choices}
      fallbackLabel={t('choices.workOn')}
      targets={targets}
      selectedKey={activeTarget?.key}
      currentProject={task.project}
      onSelectTarget={setPickedTarget}
      onPick={(choice, note, pickedSkills) => void onPick(choice, note, pickedSkills)}
      pickedText={
        picked ? t('choices.picked', { choice: picked.choiceLabel, name: picked.targetLabel }) : undefined
      }
      onResetPicked={() => clearPicked(scopeKey)}
      sending={sending}
      error={sendError}
      compact={compact}
      showNote
      availableSkills={availableSkills}
      skillsReady={skillsStatus === 'ready'}
      pickerPresentation={sheet ? 'sheet' : 'popover'}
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
        filterPlaceholder: t('choices.filter'),
        clearFilter: t('choices.clearFilter'),
        noMatch: t('choices.noMatch'),
        cancel: t('cancel'),
        expandTeam: name => t('choices.expandTeam', { name }),
        collapseTeam: name => t('choices.collapseTeam', { name }),
        noTarget: t('choices.noTarget'),
        notePlaceholder: t('choices.note'),
        sending: t('choices.sending'),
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
