// Pure UI skill picker: displays selected skills as removable chips alongside a `+ Skill` control
// that opens either a desktop popover or a mobile bottom sheet with search and project-first groups.

import { Dialog } from '@base-ui/react/dialog'
import { Popover } from '@base-ui/react/popover'
import { Check, Plus, Search, Sparkles, X } from 'lucide-react'
import { useRef, useState } from 'react'
import { filterSkills, type SkillEntry } from '../../model/skills'

export type SkillPickerLabels = {
  add: string
  search: string
  project: string
  global: string
  noMatch: string
  remove: (name: string) => string
  recommended: string
  sheetTitle: string
  done: string
}

export type SkillPickerProps = {
  skills: readonly SkillEntry[]
  selected: readonly string[]
  recommended?: readonly string[] | undefined
  onChange: (next: string[]) => void
  disabled?: boolean
  compact?: boolean
  presentation?: 'popover' | 'sheet'
  labels: SkillPickerLabels
}

export function SkillPicker({
  skills,
  selected,
  recommended,
  onChange,
  disabled = false,
  compact = false,
  presentation = 'popover',
  labels,
}: SkillPickerProps) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const sheetRef = useRef<HTMLDivElement>(null)

  if (!skills.length) return null

  const byName = new Map(skills.map(s => [s.name, s]))
  const active = selected.filter(name => byName.has(name))
  const recommendedSet = new Set(recommended ?? [])
  const filtered = filterSkills(skills, query)
  const projectSkills = filtered.filter(s => s.scope === 'project')
  const globalSkills = filtered.filter(s => s.scope === 'global')
  const isSheet = presentation === 'sheet'

  const toggle = (name: string) => {
    if (disabled) return
    onChange(active.includes(name) ? active.filter(x => x !== name) : [...active, name])
  }

  const remove = (name: string) => {
    if (disabled) return
    onChange(active.filter(x => x !== name))
  }

  const handleOpenChange = (next: boolean) => {
    setOpen(next)
    if (!next) setQuery('')
  }

  const renderGroup = (heading: string, items: readonly SkillEntry[]) => {
    if (!items.length) return null
    return (
      <div className="flex flex-col gap-0.5">
        <div
          className={`flex items-center gap-1.5 px-2 pt-2 pb-1 font-semibold text-faint ${
            isSheet ? 'text-xs' : 'text-[10.5px]'
          }`}
        >
          <span>{heading}</span>
          <span className="font-mono font-normal">{items.length}</span>
        </div>
        {items.map(skill => {
          const checked = active.includes(skill.name)
          const isRec = recommendedSet.has(skill.name)
          return (
            <button
              key={`${skill.scope}:${skill.dir}`}
              type="button"
              disabled={disabled}
              onClick={() => toggle(skill.name)}
              className={`flex w-full cursor-pointer items-start gap-2.5 rounded-lg border-0 bg-transparent text-left text-text transition-colors duration-75 hover:bg-hover active:bg-press focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-default disabled:opacity-50 ${
                isSheet ? 'min-h-11 px-2.5 py-2.5' : 'px-2 py-1.5'
              }`}
            >
              <span
                aria-hidden
                className={`mt-0.5 grid flex-none place-items-center rounded-[4px] border ${
                  isSheet ? 'size-[18px]' : 'size-3.5'
                } ${
                  checked
                    ? 'border-accent bg-accent text-accent-ink'
                    : 'border-line-strong bg-transparent text-transparent'
                }`}
              >
                <Check size={isSheet ? 12 : 10} strokeWidth={2.5} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`truncate font-mono font-semibold text-text ${
                      isSheet ? 'text-[13.5px]' : 'text-[11.5px]'
                    }`}
                  >
                    {skill.name}
                  </span>
                  {skill.scope === 'project' ? (
                    <span className="flex-none rounded bg-accent-soft px-1 text-[10px] leading-4 font-semibold text-accent">
                      {labels.project}
                    </span>
                  ) : null}
                  {isRec ? (
                    <span className="flex-none rounded bg-accent/15 px-1 text-[10px] leading-4 font-semibold text-accent">
                      {labels.recommended}
                    </span>
                  ) : null}
                </span>
                {skill.description ? (
                  <span className={`block truncate text-faint ${isSheet ? 'text-xs' : 'text-[11px]'}`}>
                    {skill.description}
                  </span>
                ) : null}
              </span>
            </button>
          )
        })}
      </div>
    )
  }

  const triggerClass = `inline-flex cursor-pointer items-center gap-1 rounded-full border border-dashed border-line-strong bg-transparent font-medium text-muted transition-colors duration-75 hover:border-accent hover:bg-accent-soft/40 hover:text-accent focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-default disabled:opacity-50 ${
    compact ? 'px-2 py-0.5 text-[11px] leading-4' : 'min-h-7 px-2.5 py-1 text-[12px] leading-4'
  }`

  const listBody = filtered.length ? (
    <>
      {renderGroup(labels.project, projectSkills)}
      {renderGroup(labels.global, globalSkills)}
    </>
  ) : (
    <p className={`m-0 px-2.5 py-4 text-faint ${isSheet ? 'text-[13px]' : 'text-[11.5px]'}`}>
      {labels.noMatch}
    </p>
  )

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {active.map(name => (
        <span
          key={name}
          className={`inline-flex max-w-full items-center gap-1 rounded-full border border-accent/35 bg-accent-soft font-mono text-accent ${
            compact ? 'px-2 py-0.5 text-[11px] leading-4' : 'px-2.5 py-1 text-[12px] leading-4'
          }`}
        >
          <Sparkles size={compact ? 10 : 11} className="flex-none" />
          <span className="min-w-0 truncate">{name}</span>
          {recommendedSet.has(name) ? (
            <span className="flex-none rounded bg-accent/15 px-1 font-sans text-[9.5px] leading-3.5 font-semibold text-accent">
              {labels.recommended}
            </span>
          ) : null}
          <button
            type="button"
            disabled={disabled}
            aria-label={labels.remove(name)}
            onClick={() => remove(name)}
            className={`grid flex-none cursor-pointer place-items-center rounded-full border-0 bg-transparent p-0 text-accent/75 hover:bg-accent/15 hover:text-accent focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-default disabled:opacity-50 ${
              compact ? 'size-3.5' : 'size-5'
            }`}
          >
            <X size={compact ? 10 : 12} />
          </button>
        </span>
      ))}

      {isSheet ? (
        <Dialog.Root open={open} onOpenChange={handleOpenChange}>
          <Dialog.Trigger disabled={disabled} className={triggerClass}>
            <Plus size={compact ? 11 : 12} />
            <span>{labels.add}</span>
          </Dialog.Trigger>
          <Dialog.Portal>
            <Dialog.Backdrop className="fixed inset-0 z-40 bg-scrim" />
            <Dialog.Popup
              ref={sheetRef}
              initialFocus={sheetRef}
              className="fixed inset-x-0 bottom-0 z-50 flex max-h-[72dvh] flex-col rounded-t-2xl border-t border-line-strong bg-raised pb-[calc(env(safe-area-inset-bottom)+12px)] text-text shadow-[0_-8px_28px_rgb(0_0_0/0.25)] outline-none"
            >
              <div className="mx-auto mt-2 mb-1 h-1 w-9 flex-none rounded-sm bg-line-strong" />
              <div className="flex flex-none items-center justify-between px-4 py-1.5">
                <Dialog.Title className="m-0 text-[15px] font-semibold">{labels.sheetTitle}</Dialog.Title>
                <Dialog.Close className="cursor-pointer border-0 bg-transparent px-1 py-1 text-[14px] font-semibold text-accent">
                  {labels.done}
                </Dialog.Close>
              </div>
              <div className="flex-none border-b border-line px-3.5 pb-2.5">
                <div className="flex items-center gap-2 rounded-[9px] border border-line bg-bg px-2.5 py-2">
                  <Search size={14} className="flex-none text-faint" />
                  <input
                    type="text"
                    value={query}
                    onChange={e => setQuery(e.target.value)}
                    placeholder={labels.search}
                    className="w-full border-0 bg-transparent text-[14px] text-text outline-none placeholder:text-faint"
                  />
                </div>
              </div>
              <div className="min-h-0 flex-1 overflow-auto px-2 pt-1 pb-2">{listBody}</div>
            </Dialog.Popup>
          </Dialog.Portal>
        </Dialog.Root>
      ) : (
        <Popover.Root open={open} onOpenChange={handleOpenChange}>
          <Popover.Trigger disabled={disabled} className={triggerClass}>
            <Plus size={compact ? 11 : 12} />
            <span>{labels.add}</span>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Positioner side="bottom" align="start" sideOffset={6} className="z-50 outline-none">
              <Popover.Popup className="flex max-h-[280px] w-[290px] max-w-[calc(100vw-24px)] flex-col overflow-hidden rounded-[10px] border border-line-strong bg-raised text-xs text-text shadow-[0_8px_28px_rgb(0_0_0/0.2)] outline-none">
                <div className="flex items-center gap-1.5 border-b border-line px-2.5 py-1.5">
                  <Search size={12} className="flex-none text-faint" />
                  <input
                    type="text"
                    value={query}
                    onChange={e => setQuery(e.target.value)}
                    placeholder={labels.search}
                    className="w-full border-0 bg-transparent text-xs text-text outline-none placeholder:text-faint"
                  />
                </div>
                <div className="min-h-0 flex-1 overflow-auto px-1.5 pt-0.5 pb-1.5">{listBody}</div>
              </Popover.Popup>
            </Popover.Positioner>
          </Popover.Portal>
        </Popover.Root>
      )}
    </div>
  )
}
