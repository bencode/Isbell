// The choices of a message or a task, in a right column: a button for each; the panel one is sent from, in
// their place once it is picked, for what it does and who gets it to be read first; then what was sent.

import { type KeyboardEvent, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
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
import { TEXT_BUTTON } from './column'

type Offered = Exclude<EffectiveChoices, { source: 'none' }>

const scopeOf = (mid: string, eff: Offered) =>
  eff.source === 'task'
    ? choiceScopeKey(mid, 'task', eff.task.id)
    : choiceScopeKey(mid, 'message', eff.message.id)

/** Where sending one of these choices stands. */
function useChoiceSending(mid: string, eff: EffectiveChoices) {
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
type ChoiceSending = ReturnType<typeof useChoiceSending>

type PanelProps = {
  mid: string
  eff: Offered
  state: ChoiceSending
  /** The label of the choice it was opened for. */
  initial?: string | undefined
  onPeekAgent: (placed: Placed) => void
}

function Panel({ mid, eff, state, initial, onPeekAgent }: PanelProps) {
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
      currentProject={project}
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

type Props = {
  mid: string
  eff: EffectiveChoices
  /** Looks at the agent a choice was sent to. */
  onPeekAgent: (placed: Placed) => void
}

export function ChoicePicker({ mid, eff, onPeekAgent }: Props) {
  const t = useI18n()
  const box = useRef<HTMLDivElement>(null)
  const state = useChoiceSending(mid, eff)
  // The choice picked, to be sent; no more so once the agent offers others.
  const [chosen, setChosen] = useState<string>()
  const choice = eff.choices.find(c => c.label === chosen)?.label
  if (eff.source === 'none') return null

  const settled = state.sending || state.pickedText !== undefined
  const pick = (label: string) => {
    flushSync(() => setChosen(label))
    const radio = box.current?.querySelector<HTMLInputElement>('input:checked')
    radio?.focus({ preventScroll: true })
    radio?.closest('label')?.scrollIntoView({ block: 'nearest' })
  }
  const cancel = () => {
    flushSync(() => setChosen(undefined))
    box.current?.querySelector('button')?.focus({ preventScroll: true })
  }
  // Escape in what floats over the panel, as its skills' list, comes here too, and is for that.
  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    const ours = e.target instanceof Node && e.currentTarget.contains(e.target)
    if (e.key !== 'Escape' || settled || !ours || e.defaultPrevented) return
    e.stopPropagation()
    cancel()
  }

  return (
    <div ref={box}>
      {settled || choice !== undefined ? (
        // biome-ignore lint/a11y/noStaticElementInteractions: Escape, from any control in it
        <div onKeyDown={onKeyDown} className="mt-2 mb-1">
          <Panel mid={mid} eff={eff} state={state} initial={choice} onPeekAgent={onPeekAgent} />
          {settled ? null : (
            <button type="button" onClick={cancel} className={`${TEXT_BUTTON} mt-1`}>
              {t('cancel')}
            </button>
          )}
        </div>
      ) : (
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {eff.choices.map(({ label }) => (
            <button
              key={label}
              type="button"
              title={label}
              onClick={() => pick(label)}
              className="max-w-full cursor-pointer truncate rounded-md border border-line-strong bg-transparent px-[9px] py-0.5 text-xs leading-[18px] text-text transition-colors duration-75 hover:border-accent hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
            >
              {label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
