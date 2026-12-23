// Reusable choice dispatch panel for tasks and messages: renders agent-proposed choices as
// selectable radio cards (with per-choice recommended skills), an editable skill composer, an
// optional note, a same-machine target selector, and an explicit Send button.

import { ArrowRight, Check, Sparkles } from 'lucide-react'
import { useId, useState } from 'react'
import {
  type Choice,
  extractChoicePromptSkills,
  resolveChoiceSkills,
  type TargetCandidate,
} from '../../model/choices'
import type { SkillEntry } from '../../model/skills'
import { SkillPicker, type SkillPickerLabels } from '../skill-picker'
import { TargetPicker } from '../target-picker'

export type ChoiceListLabels = {
  sendTo: string
  filterPlaceholder: string
  clearFilter: string
  noMatch: string
  cancel: string
  expandTeam: (lead: string) => string
  collapseTeam: (lead: string) => string
  noTarget: string
  notePlaceholder: string
  sending: string
  chooseAgain: string
  send: string
  sendAction: (target: string, choice: string) => string
  suggested: string
  skillsHeading: string
  restoreRecommended: string
  missingSkills: (names: string) => string
}

export type ChoiceListProps = {
  choices: readonly Choice[]
  /** The label of the choice selected at first, rather than the first one. */
  initialLabel?: string | undefined
  /** Single fallback action shown when `choices` is empty. */
  fallbackLabel?: string | undefined
  targets: readonly TargetCandidate[]
  selectedKey: string | undefined
  currentProject?: string | undefined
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
  skillsReady?: boolean
  pickerPresentation?: 'popover' | 'sheet'
  skillLabels?: SkillPickerLabels | undefined
  labels: ChoiceListLabels
}

const sameList = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((v, i) => v === b[i])

export function ChoiceList({
  choices,
  initialLabel,
  fallbackLabel,
  targets,
  selectedKey,
  currentProject,
  onSelectTarget,
  onPick,
  pickedText,
  onResetPicked,
  sending,
  error,
  compact = false,
  showNote = false,
  availableSkills,
  skillsReady = false,
  pickerPresentation = 'popover',
  skillLabels,
  labels,
}: ChoiceListProps) {
  const radioGroup = useId()
  const [selectedLabel, setSelectedLabel] = useState(initialLabel)
  const [edits, setEdits] = useState<Record<string, string[]>>({})
  const [note, setNote] = useState('')

  const target = targets.find(c => c.key === selectedKey) ?? targets[0]
  const disabled = sending || !target
  const hasItems = choices.length > 0 || fallbackLabel !== undefined
  if (!hasItems) return null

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

  const activeChoice = choices.find(c => c.label === selectedLabel) ?? choices[0] ?? null
  const editKey = activeChoice ? `${activeChoice.label}\0${activeChoice.prompt ?? ''}` : '__fallback__'
  const available = availableSkills ?? []
  const availableSet = new Set(available.map(s => s.name))
  const parsedActive = extractChoicePromptSkills(activeChoice?.prompt)
  const resolved = resolveChoiceSkills(parsedActive.skills, available, skillsReady)
  const hasEdit = Object.hasOwn(edits, editKey)
  const activeSkills = (hasEdit ? (edits[editKey] ?? []) : resolved.valid).filter(name =>
    availableSet.has(name),
  )
  const isModified = hasEdit && !sameList(activeSkills, resolved.valid)
  const showSkillsSection = (available.length > 0 && Boolean(skillLabels)) || resolved.missing.length > 0

  const setSkillsForActive = (next: string[]) => setEdits(prev => ({ ...prev, [editKey]: next }))
  const restoreRecommended = () =>
    setEdits(prev => {
      const { [editKey]: _drop, ...rest } = prev
      return rest
    })

  const send = () => {
    if (disabled) return
    onPick(activeChoice, note, activeSkills)
  }

  const targetRow = (
    <div
      className={`flex min-w-0 flex-1 items-center gap-1.5 ${compact ? 'text-[11px] pointer-coarse:text-[13px]' : 'text-[12.5px] pointer-coarse:text-[14px]'} text-faint`}
    >
      {target ? (
        <>
          <span className="flex-none">{labels.sendTo}</span>
          <TargetPicker
            targets={targets}
            selectedKey={target.key}
            currentProject={currentProject}
            onSelect={onSelectTarget}
            disabled={sending}
            compact={compact}
            presentation={pickerPresentation}
            triggerVariant="inline"
            labels={{
              ariaLabel: labels.sendTo,
              filterPlaceholder: labels.filterPlaceholder,
              clearFilter: labels.clearFilter,
              noMatch: labels.noMatch,
              sheetTitle: labels.sendTo,
              cancel: labels.cancel,
              expandTeam: labels.expandTeam,
              collapseTeam: labels.collapseTeam,
            }}
          />
        </>
      ) : (
        <span className="wrap-anywhere text-faint">{labels.noTarget}</span>
      )}
    </div>
  )

  const compactSendText = sending
    ? labels.sending
    : activeChoice
      ? labels.send
      : (fallbackLabel ?? labels.send)
  const fullSendText = sending
    ? labels.sending
    : activeChoice && target
      ? labels.sendAction(target.label, activeChoice.label)
      : (fallbackLabel ?? labels.send)

  return (
    <div className={`relative z-[1] flex flex-col ${compact ? 'gap-2' : 'gap-2.5'}`}>
      {choices.length > 0 ? (
        <div role="radiogroup" className={`flex flex-col ${compact ? 'gap-1' : 'gap-1.5'}`}>
          {choices.map((choice, i) => {
            const selected = activeChoice?.label === choice.label
            const parsed = extractChoicePromptSkills(choice.prompt)
            const hints = resolveChoiceSkills(parsed.skills, available, skillsReady)
            return (
              <label
                key={choice.label}
                className={`flex w-full cursor-pointer items-start gap-2 text-left text-text transition-colors duration-75 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent ${
                  sending ? 'cursor-default opacity-60' : ''
                } ${
                  compact
                    ? 'rounded-lg border px-2.5 py-2 text-xs'
                    : 'min-h-12 rounded-[11px] border px-3 py-2.5 text-[14px]'
                } ${
                  selected
                    ? 'border-accent bg-accent-soft/60'
                    : compact
                      ? 'border-line bg-bg hover:border-line-strong hover:bg-hover'
                      : 'border-line bg-raised active:bg-press'
                }`}
              >
                <input
                  type="radio"
                  name={radioGroup}
                  checked={selected}
                  disabled={sending}
                  onChange={() => setSelectedLabel(choice.label)}
                  className="sr-only"
                />
                <span
                  aria-hidden
                  className={`mt-0.5 grid flex-none place-items-center rounded-full border-[1.5px] ${
                    compact ? 'size-3.5' : 'size-[17px]'
                  } ${selected ? 'border-accent bg-accent' : 'border-line-strong bg-raised'}`}
                >
                  <span
                    className={`rounded-full bg-accent-ink ${compact ? 'size-[5px]' : 'size-1.5'} ${
                      selected ? 'opacity-100' : 'opacity-0'
                    }`}
                  />
                </span>
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="flex flex-wrap items-baseline gap-1.5 font-semibold wrap-anywhere">
                    <span>{choice.label}</span>
                    {i === 0 && choices.length > 1 ? (
                      <span className="text-[10px] font-semibold text-accent">{labels.suggested}</span>
                    ) : null}
                  </span>
                  {parsed.body ? (
                    <span
                      className={`text-muted wrap-anywhere ${
                        compact ? 'line-clamp-2 text-[11px] leading-4' : 'text-[12.5px] leading-snug'
                      }`}
                    >
                      {parsed.body}
                    </span>
                  ) : null}
                  {hints.valid.length || hints.missing.length ? (
                    <span className="mt-0.5 flex flex-wrap gap-1">
                      {hints.valid.map(name => (
                        <span
                          key={name}
                          className={`inline-flex items-center gap-0.5 rounded-full border bg-raised px-1.5 py-0 font-mono text-[10.5px] leading-4 ${
                            selected ? 'border-accent/35 text-accent' : 'border-line text-muted'
                          }`}
                        >
                          <Sparkles size={9} className="flex-none" />
                          <span>{name}</span>
                        </span>
                      ))}
                      {hints.missing.map(name => (
                        <span
                          key={name}
                          className="inline-flex items-center rounded-full border border-line bg-raised px-1.5 py-0 font-mono text-[10.5px] leading-4 text-faint line-through opacity-65"
                        >
                          {name}
                        </span>
                      ))}
                    </span>
                  ) : null}
                </span>
              </label>
            )
          })}
        </div>
      ) : null}

      <div
        className={`flex flex-col rounded-[10px] border border-line ${
          compact ? 'gap-2 bg-bg p-2.5' : 'gap-2.5 bg-raised p-3'
        }`}
      >
        {showSkillsSection ? (
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-faint">
              <span>{labels.skillsHeading}</span>
              {isModified && resolved.valid.length > 0 ? (
                <button
                  type="button"
                  disabled={sending}
                  onClick={restoreRecommended}
                  className="cursor-pointer border-0 bg-transparent p-0 text-[11px] font-medium text-accent hover:underline disabled:opacity-50"
                >
                  {labels.restoreRecommended}
                </button>
              ) : null}
            </div>
            {available.length > 0 && skillLabels ? (
              <SkillPicker
                skills={available}
                selected={activeSkills}
                recommended={resolved.valid}
                onChange={setSkillsForActive}
                disabled={sending}
                compact={compact}
                presentation={pickerPresentation}
                labels={skillLabels}
              />
            ) : null}
            {resolved.missing.length > 0 ? (
              <p className="m-0 text-[11px] leading-4 text-warn wrap-anywhere">
                {labels.missingSkills(resolved.missing.join(', '))}
              </p>
            ) : null}
          </div>
        ) : null}

        {showNote ? (
          <input
            type="text"
            value={note}
            onChange={e => setNote(e.target.value)}
            disabled={sending}
            placeholder={labels.notePlaceholder}
            className={
              compact
                ? 'w-full rounded-md border border-line bg-raised px-2 py-1.5 text-xs text-text outline-none placeholder:text-faint focus:border-accent disabled:opacity-50'
                : 'w-full rounded-[9px] border border-line bg-bg px-3 py-2 text-[14px] text-text outline-none placeholder:text-faint focus:border-accent disabled:opacity-50'
            }
          />
        ) : null}

        {compact ? (
          <div className="flex items-center gap-2">
            {targetRow}
            <button
              type="button"
              disabled={disabled}
              onClick={send}
              className="inline-flex flex-none cursor-pointer items-center gap-1 rounded-[7px] border-0 bg-accent px-2.5 py-1.5 text-xs font-semibold text-accent-ink transition-opacity duration-75 hover:opacity-90 focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-default disabled:opacity-45"
            >
              <span>{compactSendText}</span>
              <ArrowRight size={12} className="flex-none" />
            </button>
          </div>
        ) : (
          <>
            <div className="flex items-center gap-2">{targetRow}</div>
            <button
              type="button"
              disabled={disabled}
              onClick={send}
              className="flex min-h-11 w-full cursor-pointer items-center justify-center gap-1.5 rounded-[10px] border-0 bg-accent px-3.5 py-2.5 text-[14.5px] font-semibold text-accent-ink active:opacity-85 focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-default disabled:opacity-45"
            >
              <span className="min-w-0 truncate">{fullSendText}</span>
              <ArrowRight size={15} className="flex-none" />
            </button>
          </>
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
