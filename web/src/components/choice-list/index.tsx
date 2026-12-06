// Reusable choice action buttons for tasks and messages: renders agent-proposed choices (or a
// single fallback action when none exist), a same-machine target selector, and an optional note.

import { ArrowRight, Check } from 'lucide-react'
import { useState } from 'react'
import type { Choice, TargetCandidate } from '../../model/choices'
import type { SkillEntry } from '../../model/skills'
import { SkillPicker, type SkillPickerLabels } from '../skill-picker'
import { StatusDot } from '../status-dot'

export type ChoiceListLabels = {
  sendTo: string
  noTarget: string
  notePlaceholder: string
  sending: string
  lead: string
  chooseAgain: string
}

export type ChoiceListProps = {
  choices: readonly Choice[]
  /** Single fallback action shown when `choices` is empty. */
  fallbackLabel?: string | undefined
  targets: readonly TargetCandidate[]
  selectedKey: string | undefined
  onSelectTarget: (key: string) => void
  /** Called with the picked choice (or `null` for the fallback action), optional note, and selected skills. */
  onPick: (choice: Choice | null, note: string, skills: string[]) => void
  /** When set, locks this batch of choices as already dispatched until refreshed or reset. */
  pickedText?: string | undefined
  onResetPicked?: (() => void) | undefined
  sending: boolean
  error?: string | undefined
  compact?: boolean
  showNote?: boolean
  availableSkills?: readonly SkillEntry[] | undefined
  skillLabels?: SkillPickerLabels | undefined
  labels: ChoiceListLabels
}

export function ChoiceList({
  choices,
  fallbackLabel,
  targets,
  selectedKey,
  onSelectTarget,
  onPick,
  pickedText,
  onResetPicked,
  sending,
  error,
  compact = false,
  showNote = false,
  availableSkills,
  skillLabels,
  labels,
}: ChoiceListProps) {
  const [note, setNote] = useState('')
  const [selectedSkills, setSelectedSkills] = useState<string[]>([])
  const target = targets.find(c => c.key === selectedKey) ?? targets[0]
  const disabled = sending || !target
  const hasItems = choices.length > 0 || fallbackLabel !== undefined
  if (!hasItems) return null

  const availableNames = availableSkills ? new Set(availableSkills.map(s => s.name)) : null
  const validSkills = availableNames ? selectedSkills.filter(name => availableNames.has(name)) : []

  if (pickedText) {
    return (
      <div
        className={`relative z-[1] flex items-center gap-2 rounded-lg border border-line bg-raised-2/70 ${compact ? 'px-2.5 py-1.5 text-[11.5px]' : 'px-3.5 py-2.5 text-[13px]'} text-muted`}
      >
        <Check size={compact ? 12 : 14} className="flex-none text-ok" />
        <span className="min-w-0 flex-1 wrap-anywhere">{pickedText}</span>
        {onResetPicked ? (
          <button
            type="button"
            onClick={onResetPicked}
            className="flex-none cursor-pointer border-0 bg-transparent p-0 text-inherit underline decoration-line-strong underline-offset-2 hover:text-text focus-visible:outline-2 focus-visible:outline-accent"
          >
            {labels.chooseAgain}
          </button>
        ) : null}
      </div>
    )
  }

  const buttonClass = compact
    ? 'flex w-full cursor-pointer items-center gap-2 rounded-md border border-line bg-bg px-2.5 py-1.5 text-left text-xs font-medium text-text transition-colors duration-75 hover:border-accent/50 hover:bg-accent-soft/60 focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-default disabled:opacity-50'
    : 'flex min-h-11 w-full cursor-pointer items-center gap-2.5 rounded-[10px] border border-line bg-raised px-3.5 py-2.5 text-left text-[14px] font-medium text-text active:bg-press focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-default disabled:opacity-50'

  const trigger = (choice: Choice | null) => {
    if (disabled) return
    onPick(choice, note, validSkills)
  }

  return (
    <div className={`relative z-[1] flex flex-col ${compact ? 'gap-1.5' : 'gap-2'}`}>
      <div className={`flex flex-col ${compact ? 'gap-1' : 'gap-1.5'}`}>
        {choices.length > 0 ? (
          choices.map((choice, i) => (
            <button
              key={choice.label}
              type="button"
              disabled={disabled}
              title={choice.prompt}
              onClick={() => trigger(choice)}
              className={`${buttonClass} ${i === 0 ? 'border-accent/40 bg-accent-soft/35' : ''}`}
            >
              <span className="min-w-0 flex-1 wrap-anywhere">{choice.label}</span>
              <ArrowRight size={compact ? 12 : 15} className="flex-none text-accent opacity-80" />
            </button>
          ))
        ) : fallbackLabel ? (
          <button
            type="button"
            disabled={disabled}
            onClick={() => trigger(null)}
            className={`${buttonClass} border-accent/40 bg-accent-soft/35`}
          >
            <span className="min-w-0 flex-1 wrap-anywhere">{sending ? labels.sending : fallbackLabel}</span>
            <ArrowRight size={compact ? 12 : 15} className="flex-none text-accent opacity-80" />
          </button>
        ) : null}
      </div>

      {showNote ? (
        <input
          type="text"
          value={note}
          onChange={e => setNote(e.target.value)}
          disabled={sending}
          placeholder={labels.notePlaceholder}
          className={
            compact
              ? 'w-full rounded-md border border-line bg-bg px-2 py-1 text-xs text-text outline-none placeholder:text-faint focus:border-accent disabled:opacity-50'
              : 'w-full rounded-[9px] border border-line bg-raised px-3 py-2 text-[14px] text-text outline-none placeholder:text-faint focus:border-accent disabled:opacity-50'
          }
        />
      ) : null}

      {availableSkills?.length && skillLabels ? (
        <SkillPicker
          skills={availableSkills}
          selected={validSkills}
          onChange={setSelectedSkills}
          disabled={sending}
          compact={compact}
          labels={skillLabels}
        />
      ) : null}

      <div
        className={`flex items-center gap-1.5 ${compact ? 'text-[11px] pointer-coarse:text-[13px]' : 'text-[12.5px] pointer-coarse:text-[14px]'} text-faint`}
      >
        {target ? (
          <>
            <span className="flex-none">{labels.sendTo}</span>
            <StatusDot status={target.placed.session.status} />
            {targets.length > 1 ? (
              <select
                aria-label={labels.sendTo}
                value={target.key}
                disabled={sending}
                onChange={e => onSelectTarget(e.target.value)}
                className={`min-w-0 cursor-pointer truncate rounded border border-transparent bg-transparent py-0 pr-1 font-medium text-text outline-none hover:border-line focus:border-accent disabled:cursor-default ${compact ? 'text-[11px]' : 'text-[12.5px]'}`}
              >
                {targets.map(c => (
                  <option key={c.key} value={c.key}>
                    {c.isLead ? `${c.label} (${labels.lead})` : c.label}
                  </option>
                ))}
              </select>
            ) : (
              <span className="min-w-0 truncate font-medium text-text">{target.label}</span>
            )}
            {sending ? <span className="ml-auto flex-none text-accent">{labels.sending}</span> : null}
          </>
        ) : (
          <span className="wrap-anywhere text-faint">{labels.noTarget}</span>
        )}
      </div>

      {error ? (
        <p className={`m-0 wrap-anywhere text-danger ${compact ? 'text-[11px]' : 'text-[12.5px]'}`}>
          {error}
        </p>
      ) : null}
    </div>
  )
}
