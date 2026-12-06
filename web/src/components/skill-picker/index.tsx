// Pure UI skill picker: displays selected skills as removable chips alongside a compact `+ Skill`
// popover with search and project-first grouping.

import { Popover } from '@base-ui/react/popover'
import { Check, Plus, Search, Sparkles, X } from 'lucide-react'
import { useState } from 'react'
import { filterSkills, type SkillEntry } from '../../model/skills'

export type SkillPickerLabels = {
  add: string
  search: string
  project: string
  global: string
  noMatch: string
  remove: (name: string) => string
}

export type SkillPickerProps = {
  skills: readonly SkillEntry[]
  selected: readonly string[]
  onChange: (next: string[]) => void
  disabled?: boolean
  compact?: boolean
  labels: SkillPickerLabels
}

export function SkillPicker({
  skills,
  selected,
  onChange,
  disabled = false,
  compact = false,
  labels,
}: SkillPickerProps) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')

  if (!skills.length) return null

  const byName = new Map(skills.map(s => [s.name, s]))
  const active = selected.filter(name => byName.has(name))
  const filtered = filterSkills(skills, query)
  const projectSkills = filtered.filter(s => s.scope === 'project')
  const globalSkills = filtered.filter(s => s.scope === 'global')

  const toggle = (name: string) => {
    if (disabled) return
    onChange(active.includes(name) ? active.filter(x => x !== name) : [...active, name])
  }

  const remove = (name: string) => {
    if (disabled) return
    onChange(active.filter(x => x !== name))
  }

  const renderGroup = (heading: string, items: readonly SkillEntry[]) => {
    if (!items.length) return null
    return (
      <div className="flex flex-col gap-0.5">
        <div className="flex items-center gap-1.5 px-2 pt-1.5 pb-0.5 text-[10.5px] font-semibold text-faint">
          <span>{heading}</span>
          <span className="font-mono font-normal">{items.length}</span>
        </div>
        {items.map(skill => {
          const checked = active.includes(skill.name)
          return (
            <button
              key={`${skill.scope}:${skill.dir}`}
              type="button"
              disabled={disabled}
              onClick={() => toggle(skill.name)}
              className="flex w-full cursor-pointer items-start gap-2 rounded-md border-0 bg-transparent px-2 py-1.5 text-left text-text transition-colors duration-75 hover:bg-hover focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-default disabled:opacity-50"
            >
              <span
                aria-hidden
                className={`mt-0.5 grid size-3.5 flex-none place-items-center rounded-[4px] border ${
                  checked
                    ? 'border-accent bg-accent text-accent-ink'
                    : 'border-line-strong bg-transparent text-transparent'
                }`}
              >
                <Check size={10} strokeWidth={2.5} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5">
                  <span className="truncate font-mono text-[11.5px] font-semibold text-text">
                    {skill.name}
                  </span>
                  {skill.scope === 'project' ? (
                    <span className="flex-none rounded bg-accent-soft px-1 text-[10px] leading-4 font-semibold text-accent">
                      {labels.project}
                    </span>
                  ) : null}
                </span>
                {skill.description ? (
                  <span className="block truncate text-[11px] text-faint">{skill.description}</span>
                ) : null}
              </span>
            </button>
          )
        })}
      </div>
    )
  }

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
          <button
            type="button"
            disabled={disabled}
            aria-label={labels.remove(name)}
            onClick={() => remove(name)}
            className="grid size-3.5 flex-none cursor-pointer place-items-center rounded-full border-0 bg-transparent p-0 text-accent/75 hover:bg-accent/15 hover:text-accent focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-default disabled:opacity-50"
          >
            <X size={10} />
          </button>
        </span>
      ))}
      <Popover.Root
        open={open}
        onOpenChange={next => {
          setOpen(next)
          if (!next) setQuery('')
        }}
      >
        <Popover.Trigger
          disabled={disabled}
          className={`inline-flex cursor-pointer items-center gap-1 rounded-full border border-dashed border-line-strong bg-transparent font-medium text-muted transition-colors duration-75 hover:border-accent hover:bg-accent-soft/40 hover:text-accent focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-default disabled:opacity-50 ${
            compact ? 'px-2 py-0.5 text-[11px] leading-4' : 'min-h-7 px-2.5 py-1 text-[12px] leading-4'
          }`}
        >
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
              <div className="min-h-0 flex-1 overflow-auto px-1.5 pt-0.5 pb-1.5">
                {filtered.length ? (
                  <>
                    {renderGroup(labels.project, projectSkills)}
                    {renderGroup(labels.global, globalSkills)}
                  </>
                ) : (
                  <p className="m-0 px-2 py-3 text-[11.5px] text-faint">{labels.noMatch}</p>
                )}
              </div>
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
    </div>
  )
}
