// Pure UI grouped target picker: opens a desktop popover (auto-focusing the name filter) or a
// mobile bottom sheet (without auto-popping the soft keyboard) showing online team leads with
// collapsible members and ungrouped online targets.

import { Dialog } from '@base-ui/react/dialog'
import { Popover } from '@base-ui/react/popover'
import { Check, ChevronDown, ChevronRight, Search, X } from 'lucide-react'
import { type KeyboardEvent, type MouseEvent, useEffect, useMemo, useRef, useState } from 'react'
import {
  filterTargets,
  groupTargets,
  type TargetCandidate,
  type TargetGroups,
  type TargetTeam,
} from '../../model/choices'
import { composing } from '../../utils/submit-key'
import { RoleAvatar } from '../role-avatar'
import { StatusDot } from '../status-dot'

export type TargetPickerLabels = {
  ariaLabel: string
  filterPlaceholder: string
  clearFilter: string
  noMatch: string
  sheetTitle: string
  cancel: string
  expandTeam: (lead: string) => string
  collapseTeam: (lead: string) => string
}

export type TargetPickerProps = {
  targets: readonly TargetCandidate[]
  selectedKey: string | undefined
  currentProject?: string | undefined
  onSelect: (key: string) => void
  disabled?: boolean
  compact?: boolean
  presentation?: 'popover' | 'sheet'
  /** `'inline'`: compact trigger in ChoiceList's "To" row; `'card'`: full-width row in PhoneNewTask. */
  triggerVariant?: 'inline' | 'card'
  labels: TargetPickerLabels
}

type NavRow =
  | { kind: 'lead'; team: TargetTeam; candidate: TargetCandidate; open: boolean }
  | { kind: 'member'; team: TargetTeam; candidate: TargetCandidate; last: boolean }
  | { kind: 'solo'; candidate: TargetCandidate }
  | { kind: 'filtered'; candidate: TargetCandidate; isTeamLead: boolean; leadLabel?: string | undefined }

type DisplayRow = { kind: 'divider'; id: string } | NavRow

const defaultExpanded = (groups: TargetGroups, selectedKey: string): Set<string> =>
  new Set(
    groups.teams
      .filter(
        t => t.isCurrentProject || t.lead.key === selectedKey || t.members.some(m => m.key === selectedKey),
      )
      .map(t => t.id),
  )

function buildGroupedRows(groups: TargetGroups, expanded: ReadonlySet<string>) {
  const displayRows: DisplayRow[] = []
  for (const team of groups.teams) {
    const teamOpen = expanded.has(team.id)
    displayRows.push({ kind: 'lead', team, candidate: team.lead, open: teamOpen })
    if (teamOpen) {
      const lastIdx = team.members.length - 1
      team.members.forEach((candidate, i) => {
        displayRows.push({ kind: 'member', team, candidate, last: i === lastIdx })
      })
    }
  }
  if (groups.solo.length > 0) {
    if (groups.teams.length > 0) displayRows.push({ kind: 'divider', id: 'before-solo' })
    for (const candidate of groups.solo) displayRows.push({ kind: 'solo', candidate })
  }
  const navRows = displayRows.filter((r): r is NavRow => r.kind !== 'divider')
  return { displayRows, navRows }
}

export function TargetPicker({
  targets,
  selectedKey,
  currentProject,
  onSelect,
  disabled = false,
  compact = false,
  presentation = 'popover',
  triggerVariant = 'inline',
  labels,
}: TargetPickerProps) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set())
  const [activeKey, setActiveKey] = useState<string | undefined>(undefined)
  const [scrollSeq, setScrollSeq] = useState(0)
  const lastScrollSeq = useRef(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const sheetRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  const groups = useMemo(() => groupTargets(targets, currentProject), [targets, currentProject])
  const byKey = useMemo(() => new Map(targets.map(c => [c.key, c])), [targets])
  const multiMachine = useMemo(() => new Set(targets.map(c => c.placed.session.mid)).size > 1, [targets])

  const target = byKey.get(selectedKey ?? '') ?? targets[0]
  const isSheet = presentation === 'sheet'
  const filtering = query.trim().length > 0

  const { displayRows, navRows } = useMemo(() => {
    if (filtering) {
      const hits = filterTargets(groups, query)
      const nav: NavRow[] = hits.map(h => ({
        kind: 'filtered',
        candidate: h.candidate,
        isTeamLead: h.isTeamLead,
        ...(h.leadLabel !== undefined ? { leadLabel: h.leadLabel } : {}),
      }))
      return { displayRows: nav as DisplayRow[], navRows: nav }
    }
    return buildGroupedRows(groups, expanded)
  }, [filtering, groups, query, expanded])

  const resolvedIdx = useMemo(() => {
    if (navRows.length === 0) return 0
    if (activeKey !== undefined) {
      const idx = navRows.findIndex(r => r.candidate.key === activeKey)
      if (idx >= 0) return idx
    }
    return 0
  }, [navRows, activeKey])

  // Close cleanly if targets drop to <= 1 while open so a later remount does not spontaneously reopen.
  useEffect(() => {
    if (open && targets.length <= 1) setOpen(false)
  }, [open, targets.length])

  // Only scroll when scrollSeq advances (open, keyboard navigation, or filter reset) — never on hover.
  useEffect(() => {
    if (!open || scrollSeq === lastScrollSeq.current) return
    lastScrollSeq.current = scrollSeq
    const scroll = () =>
      listRef.current?.querySelector<HTMLElement>(`[data-nav="${resolvedIdx}"]`)?.scrollIntoView({
        block: 'nearest',
      })
    scroll()
    // Base UI Popover computes `--available-height` after the first paint; re-check on the next frame.
    const raf = requestAnimationFrame(scroll)
    return () => cancelAnimationFrame(raf)
  }, [open, resolvedIdx, scrollSeq])

  if (!target) return null

  const handleOpenChange = (next: boolean) => {
    setOpen(next)
    setQuery('')
    if (next) {
      const nextExpanded = defaultExpanded(groups, target.key)
      setExpanded(nextExpanded)
      const initialNav = buildGroupedRows(groups, nextExpanded).navRows
      const found = initialNav.find(r => r.candidate.key === target.key)
      setActiveKey(found ? found.candidate.key : initialNav[0]?.candidate.key)
      setScrollSeq(s => s + 1)
    } else {
      setActiveKey(undefined)
    }
  }

  const pick = (key: string) => {
    if (disabled) return
    onSelect(key)
    handleOpenChange(false)
  }

  const toggleTeam = (teamId: string) => {
    const closing = expanded.has(teamId)
    if (closing) {
      const team = groups.teams.find(t => t.id === teamId)
      if (team?.members.some(m => m.key === activeKey)) setActiveKey(team.lead.key)
    }
    setExpanded(prev => {
      const next = new Set(prev)
      if (next.has(teamId)) next.delete(teamId)
      else next.add(teamId)
      return next
    })
  }

  const keepFocus = (e: MouseEvent) => {
    if (!isSheet) e.preventDefault()
  }

  const handleKeyDown = (e: KeyboardEvent) => {
    if (composing(e.nativeEvent)) return

    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      // Stop native propagation so outer Base UI Popover/Dialog document-level Escape listeners stay open.
      e.nativeEvent.stopImmediatePropagation()
      handleOpenChange(false)
      return
    }

    // Let tabbable buttons (such as the mobile sheet's Cancel button) handle Enter/Space natively.
    if (e.target instanceof HTMLElement && e.target.closest('button')) return

    const n = navRows.length
    const cur = navRows[resolvedIdx]

    if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (n > 0) {
        const nextRow = navRows[(resolvedIdx + 1) % n]
        if (nextRow) setActiveKey(nextRow.candidate.key)
        setScrollSeq(s => s + 1)
      }
      return
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault()
      if (n > 0) {
        const prevRow = navRows[(resolvedIdx - 1 + n) % n]
        if (prevRow) setActiveKey(prevRow.candidate.key)
        setScrollSeq(s => s + 1)
      }
      return
    }
    if (e.key === 'Enter') {
      e.preventDefault()
      if (cur) pick(cur.candidate.key)
      return
    }
    if (query === '' && cur) {
      if (e.key === 'ArrowRight' && cur.kind === 'lead' && !cur.open) {
        e.preventDefault()
        toggleTeam(cur.team.id)
      } else if (e.key === 'ArrowLeft') {
        if (cur.kind === 'lead' && cur.open) {
          e.preventDefault()
          toggleTeam(cur.team.id)
        } else if (cur.kind === 'member') {
          e.preventDefault()
          setActiveKey(cur.team.lead.key)
          setScrollSeq(s => s + 1)
        }
      }
    }
  }

  // Single candidate: no popover/sheet needed
  if (targets.length === 1) {
    if (triggerVariant === 'card') {
      return (
        <div className="mx-3 flex min-h-14 items-center gap-2.5 rounded-[11px] border border-line bg-raised px-[13px] py-[7px] text-text">
          <RoleAvatar name={target.label} status={target.placed.session.status} muted={!target.role} />
          <span className="min-w-0 flex-1 truncate text-[15px] font-medium">{target.label}</span>
        </div>
      )
    }
    return (
      <span className="inline-flex min-w-0 items-center gap-1.5 font-medium text-text">
        <StatusDot status={target.placed.session.status} />
        <span className="min-w-0 truncate">{target.label}</span>
      </span>
    )
  }

  const triggerAriaLabel = `${labels.ariaLabel}: ${target.label}`

  const triggerBody =
    triggerVariant === 'card' ? (
      <>
        <RoleAvatar name={target.label} status={target.placed.session.status} muted={!target.role} />
        <span className="flex min-w-0 flex-1 items-baseline gap-1.5 overflow-hidden">
          <span className={`truncate text-[15px] font-medium ${multiMachine ? 'max-w-[65%] shrink-0' : ''}`}>
            {target.label}
          </span>
          {multiMachine ? (
            <span className="min-w-0 flex-1 truncate text-[12.5px] font-normal text-faint">
              {target.placed.project.machine}
            </span>
          ) : null}
        </span>
        <ChevronDown size={16} className="flex-none text-faint" />
      </>
    ) : (
      <>
        <StatusDot status={target.placed.session.status} />
        <span className="min-w-0 truncate">{target.label}</span>
        <ChevronDown size={compact ? 11 : 12} className="flex-none text-faint" />
      </>
    )

  const triggerClass =
    triggerVariant === 'card'
      ? 'mx-3 flex min-h-14 w-[calc(100%-24px)] cursor-pointer items-center gap-2.5 rounded-[11px] border border-line bg-raised px-[13px] py-[7px] text-left text-text transition-colors duration-75 active:bg-press focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-default disabled:opacity-50'
      : `inline-flex min-w-0 max-w-full cursor-pointer items-center gap-1.5 rounded border border-transparent bg-transparent px-1 py-0 font-medium text-text outline-none transition-colors duration-75 hover:border-line hover:bg-hover focus-visible:border-accent disabled:cursor-default disabled:opacity-50 ${compact ? 'text-[11px] pointer-coarse:text-[13px]' : 'text-[12.5px] pointer-coarse:text-[14px]'}`

  const filterBar = (
    <div
      className={
        isSheet
          ? 'flex items-center gap-2 rounded-[9px] border border-line bg-bg px-2.5 py-2'
          : 'flex flex-none items-center gap-1.5 border-b border-line px-2.5 py-1.5'
      }
    >
      <Search size={isSheet ? 14 : 12} className="flex-none text-faint" />
      <input
        ref={inputRef}
        type="text"
        value={query}
        onChange={e => {
          setQuery(e.target.value)
          setActiveKey(undefined)
          setScrollSeq(s => s + 1)
        }}
        placeholder={labels.filterPlaceholder}
        className={`w-full border-0 bg-transparent text-text outline-none placeholder:text-faint ${
          isSheet ? 'text-[14px]' : 'text-xs'
        }`}
      />
      {query ? (
        <button
          type="button"
          tabIndex={-1}
          aria-label={labels.clearFilter}
          onMouseDown={keepFocus}
          onClick={() => {
            setQuery('')
            setActiveKey(undefined)
            setScrollSeq(s => s + 1)
            if (!isSheet) inputRef.current?.focus()
          }}
          className="grid size-5 flex-none cursor-pointer place-items-center rounded border-0 bg-transparent text-faint hover:bg-hover hover:text-text"
        >
          <X size={isSheet ? 14 : 12} />
        </button>
      ) : null}
    </div>
  )

  let navCursor = 0
  const listBody =
    filtering && navRows.length === 0 ? (
      <p className={`m-0 px-2.5 py-4 text-center text-faint ${isSheet ? 'text-[13px]' : 'text-xs'}`}>
        {labels.noMatch}
      </p>
    ) : (
      <div role="listbox" aria-label={labels.ariaLabel} className="flex flex-col">
        {displayRows.map(row => {
          if (row.kind === 'divider') {
            return <div key={`d:${row.id}`} className="mx-1.5 my-1 h-px bg-line" />
          }

          const idx = navCursor++
          const active = idx === resolvedIdx
          const picked = row.candidate.key === target.key
          const isMember = row.kind === 'member'
          const isLead = row.kind === 'lead'
          const bold = isLead || (row.kind === 'filtered' && row.isTeamLead)
          const faintHint = [
            row.kind === 'filtered' ? row.leadLabel : undefined,
            multiMachine ? row.candidate.placed.project.machine : undefined,
          ]
            .filter(Boolean)
            .join(' · ')

          return (
            <div
              key={`${row.kind}:${row.candidate.key}`}
              data-nav={idx}
              data-highlighted={active ? '' : undefined}
              className={`relative flex items-center rounded-[7px] transition-colors duration-75 ${
                isMember
                  ? isSheet
                    ? 'min-h-[42px] py-1.5 pr-2 pl-10'
                    : 'min-h-[30px] py-1 pr-1.5 pl-[34px]'
                  : isSheet
                    ? 'min-h-11 py-1.5 pr-2 pl-3'
                    : 'min-h-8 py-1 pr-1.5 pl-2'
              } ${active ? 'bg-selected' : 'hover:bg-hover'}`}
            >
              {isMember ? (
                <span
                  aria-hidden
                  className={`absolute top-0 border-l border-line ${isSheet ? 'left-[22px]' : 'left-[18px]'} ${
                    row.last ? 'bottom-1/2' : 'bottom-0'
                  }`}
                />
              ) : null}
              <button
                type="button"
                role="option"
                aria-selected={picked}
                tabIndex={-1}
                onMouseDown={keepFocus}
                onMouseEnter={() => setActiveKey(row.candidate.key)}
                onClick={() => pick(row.candidate.key)}
                className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 border-0 bg-transparent p-0 text-left text-text outline-none after:absolute after:inset-0"
              >
                <RoleAvatar
                  name={row.candidate.label}
                  status={row.candidate.placed.session.status}
                  size={isSheet ? 'sm' : 'xs'}
                  muted={!row.candidate.role}
                />
                <span className="flex min-w-0 flex-1 items-baseline gap-1.5 overflow-hidden">
                  <span
                    className={`truncate ${isSheet ? 'text-[14.5px]' : 'text-[12.5px]'} ${
                      bold ? 'font-semibold' : 'font-medium'
                    } ${faintHint ? 'max-w-[68%] shrink-0' : ''}`}
                  >
                    {row.candidate.label}
                  </span>
                  {faintHint ? (
                    <span
                      className={`min-w-0 flex-1 truncate font-normal text-faint ${
                        isSheet ? 'text-[13px]' : 'text-[11.5px]'
                      }`}
                    >
                      {faintHint}
                    </span>
                  ) : null}
                </span>
                {picked ? <Check size={isSheet ? 15 : 13} className="flex-none text-accent" /> : null}
              </button>
              {isLead ? (
                <button
                  type="button"
                  tabIndex={-1}
                  aria-expanded={row.open}
                  aria-label={
                    row.open
                      ? labels.collapseTeam(row.candidate.label)
                      : labels.expandTeam(row.candidate.label)
                  }
                  onMouseDown={keepFocus}
                  onMouseEnter={() => setActiveKey(row.candidate.key)}
                  onClick={() => toggleTeam(row.team.id)}
                  className={`relative z-[1] ml-0.5 grid flex-none cursor-pointer place-items-center rounded-[5px] border-0 bg-transparent text-faint hover:bg-hover hover:text-text ${
                    isSheet ? 'size-8 active:bg-press' : 'size-6'
                  }`}
                >
                  {row.open ? (
                    <ChevronDown size={isSheet ? 15 : 12} />
                  ) : (
                    <ChevronRight size={isSheet ? 15 : 12} />
                  )}
                </button>
              ) : null}
            </div>
          )
        })}
      </div>
    )

  if (isSheet) {
    return (
      <Dialog.Root open={open} onOpenChange={handleOpenChange}>
        <Dialog.Trigger disabled={disabled} aria-label={triggerAriaLabel} className={triggerClass}>
          {triggerBody}
        </Dialog.Trigger>
        <Dialog.Portal>
          <Dialog.Backdrop className="fixed inset-0 z-40 bg-scrim" />
          <Dialog.Popup
            ref={sheetRef}
            initialFocus={sheetRef}
            onKeyDown={handleKeyDown}
            className="fixed inset-x-0 bottom-0 z-50 flex max-h-[72dvh] flex-col rounded-t-2xl border-t border-line-strong bg-raised pb-[calc(env(safe-area-inset-bottom)+12px)] text-text shadow-[0_-8px_28px_rgb(0_0_0/0.25)] outline-none"
          >
            <div className="mx-auto mt-2 mb-1 h-1 w-9 flex-none rounded-sm bg-line-strong" />
            <div className="flex flex-none items-center justify-between px-4 py-1.5">
              <Dialog.Title className="m-0 text-[15px] font-semibold">{labels.sheetTitle}</Dialog.Title>
              <Dialog.Close className="cursor-pointer border-0 bg-transparent px-1 py-1 text-[14px] font-semibold text-accent">
                {labels.cancel}
              </Dialog.Close>
            </div>
            <div className="flex-none border-b border-line px-3.5 pb-2.5">{filterBar}</div>
            <div ref={listRef} className="min-h-0 flex-1 overflow-auto px-2 pt-1 pb-2">
              {listBody}
            </div>
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>
    )
  }

  return (
    <Popover.Root open={open} onOpenChange={handleOpenChange}>
      <Popover.Trigger disabled={disabled} aria-label={triggerAriaLabel} className={triggerClass}>
        {triggerBody}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="bottom" align="start" sideOffset={6} className="z-50 outline-none">
          <Popover.Popup
            initialFocus={inputRef}
            onKeyDown={handleKeyDown}
            className="index-card-lifted flex max-h-[min(440px,var(--available-height))] w-[256px] max-w-[calc(100vw-24px)] flex-col overflow-hidden rounded-[10px] border border-line-strong bg-raised text-xs text-text outline-none"
          >
            {filterBar}
            <div ref={listRef} className="min-h-0 flex-1 overflow-auto p-1">
              {listBody}
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}
