// The left column, in two tabs: the agents, and the projects. It narrows to a rail of marks, and is
// dragged wider, on either tab, each at its own width. Both lists stay as they were left: the agents
// asleep while out of sight, the projects at work, as they keep what each machine lists and how its
// update goes. Changing tabs sets its width at once: columns moving while the frame's width does would
// be squeezed.

import { Bot, ChevronsLeft, ChevronsRight, Info, LayoutGrid, type LucideIcon } from 'lucide-react'
import { Activity, type PointerEvent, useState } from 'react'
import { ICON, IconButton, SMALL_ICON } from '../../components/icon-button'
import { type Key, useI18n } from '../../core/i18n'
import { LEFT_WIDTH, type LeftTab, setLeft, setLeftWidth, toggleLeft, useLocal } from '../../core/prefs'
import { useProjects, useSpaceView } from '../../core/space'
import type { Overlay } from '../../features/settings/settings-dialog'
import { flagged } from '../../features/upgrade/upgrade-section'
import { lanes } from '../../model/projects'
import { ActiveSessions, AgentsTools } from './active-sessions'
import { BAR } from './bar'
import { Count } from './column'
import { FoldedAgents } from './folded-agents'
import { ProjectsRail } from './projects-rail'
import { SettingsMenu } from './settings-menu'

const TABS: { tab: LeftTab; Icon: LucideIcon; label: Key }[] = [
  { tab: 'agents', Icon: Bot, label: 'workbench.agents' },
  { tab: 'projects', Icon: LayoutGrid, label: 'side.projects' },
]
const SHUT_WIDTH = 52
const KEY_STEP = 10

const TAB =
  'relative flex h-full flex-none cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-[13px] whitespace-nowrap transition-colors duration-75 hover:text-text focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent'
// Beside the agents' tools, in a narrow column, the tabs close up.
const APART = 'last-of-type:ml-1'
const CLOSE = 'last-of-type:ml-1 @max-[230px]:-ml-2 @max-[230px]:last-of-type:-ml-1'
const TAB_ON =
  "font-semibold text-text after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-text after:content-['']"

/** The edge held: on which tab, where the pointer would be at no width, and the width meanwhile. Were
 * the tab to change before it is let go, the other one's width is left alone. */
type Drag = { tab: LeftTab; from: number; px: number }

/** The column's edge, dragged or moved with the arrow keys; `onDrag` tells the drag meanwhile, and
 * nothing once let go. */
function Edge({
  tab,
  width,
  drag,
  onDrag,
}: {
  tab: LeftTab
  width: number
  drag: Drag | undefined
  onDrag: (drag: Drag | undefined) => void
}) {
  const t = useI18n()
  const label = t('workbench.resizeLeft')
  const { min, max } = LEFT_WIDTH[tab]
  const held = drag?.tab === tab ? drag : undefined
  const at = (e: PointerEvent, from: number) => Math.min(max, Math.max(min, e.clientX - from))
  return (
    // biome-ignore lint/a11y/useSemanticElements: an <hr> cannot be dragged
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      title={label}
      aria-valuenow={width}
      aria-valuemin={min}
      aria-valuemax={max}
      tabIndex={0}
      onPointerDown={e => {
        if (e.button) return
        e.currentTarget.setPointerCapture(e.pointerId)
        onDrag({ tab, from: e.clientX - width, px: width })
      }}
      onPointerMove={e => held && onDrag({ ...held, px: at(e, held.from) })}
      onPointerUp={e => {
        if (held) setLeftWidth(tab, at(e, held.from))
        onDrag(undefined)
      }}
      onPointerCancel={() => onDrag(undefined)}
      onKeyDown={e => {
        const step = { ArrowLeft: -KEY_STEP, ArrowRight: KEY_STEP }[e.key]
        if (!step) return
        e.preventDefault()
        setLeftWidth(tab, width + step)
      }}
      className={`absolute inset-y-0 -right-1 z-20 w-[9px] cursor-ew-resize touch-none outline-none before:absolute before:inset-y-0 before:left-1 before:w-px before:content-[''] hover:before:bg-accent focus-visible:before:bg-accent ${held ? 'before:bg-accent' : ''}`}
    />
  )
}

/** The tabs: in a line atop the column, or as marks down the rail. */
function Tabs({ shut }: { shut: boolean }) {
  const t = useI18n()
  const { left } = useLocal().layout
  const { machines } = useSpaceView()
  const asking = lanes(useProjects()).asking.length
  const newer = machines.some(m => flagged(m, { phase: 'idle' }))
  return TABS.map(({ tab, Icon, label }) => {
    const on = left === tab
    const count = tab === 'agents' ? asking : 0
    const update = tab === 'projects' && newer
    const name = count
      ? t('workbench.asking', { name: t(label), n: count })
      : update
        ? `${t(label)} · ${t('upgrade.mark')}`
        : t(label)
    const press = { 'aria-pressed': on, onClick: () => setLeft(tab) }
    if (shut)
      return (
        <span key={tab} className="relative">
          <IconButton
            label={name}
            side="right"
            className={
              on
                ? "relative bg-selected text-text before:absolute before:inset-y-[5px] before:-left-[10px] before:w-0.5 before:rounded-full before:bg-accent before:content-['']"
                : ''
            }
            {...press}
          >
            <Icon {...ICON} />
          </IconButton>
          <Count n={count} className="absolute -top-1 -right-1 shadow-[0_0_0_2px_var(--side)]" />
          {update ? <span className="absolute top-0 right-0 size-1.5 rounded-full bg-accent" /> : null}
        </span>
      )
    return (
      <button
        key={tab}
        type="button"
        aria-label={name}
        title={update ? t('upgrade.mark') : undefined}
        className={`${TAB} ${left === 'agents' ? CLOSE : APART} ${on ? TAB_ON : 'font-medium text-muted'}`}
        {...press}
      >
        {t(label)}
        <Count n={count} />
        {update ? <Info {...SMALL_ICON} className="text-accent" /> : null}
      </button>
    )
  })
}

export function LeftColumn({ onOverlay }: { onOverlay: (overlay: Overlay) => void }) {
  const t = useI18n()
  const { left, leftShut: shut, leftWidth } = useLocal().layout
  const [drag, setDrag] = useState<Drag>()
  // Only folding is seen to move.
  const [folding, setFolding] = useState(false)
  const agents = left === 'agents' && !shut
  const open = drag?.tab === left ? drag.px : leftWidth[left]
  return (
    <div
      className={`relative flex-none ${folding ? 'transition-[width] duration-200 ease-fold motion-reduce:transition-none' : ''}`}
      style={{ width: shut ? SHUT_WIDTH : open }}
      onTransitionEnd={e => e.target === e.currentTarget && setFolding(false)}
    >
      <nav
        aria-label={t('workbench.left')}
        className={`flex h-full flex-col overflow-hidden border-r border-line ${agents ? 'bg-bg' : 'bg-side'}`}
      >
        <div className={`${BAR} @container gap-2.5 bg-side pr-2 pl-3`}>
          <IconButton
            label={t(shut ? 'workbench.unfoldLeft' : 'workbench.foldLeft')}
            side="right"
            onClick={() => {
              setFolding(true)
              toggleLeft()
            }}
            className="-mr-1"
          >
            {shut ? <ChevronsRight {...ICON} /> : <ChevronsLeft {...ICON} />}
          </IconButton>
          {shut ? null : <Tabs shut={false} />}
          {agents ? (
            <span className="ml-auto flex min-w-0">
              <AgentsTools />
            </span>
          ) : null}
        </div>
        {shut ? (
          <div className="flex flex-none flex-col items-start gap-1 pt-[7px] pb-0.5 pl-3">
            <Tabs shut />
          </div>
        ) : null}
        <Activity mode={agents ? 'visible' : 'hidden'}>
          {/* Folding uncovers it, as it does the projects: they keep their width rather than being
              squeezed. */}
          <div className="flex min-h-0 flex-1 flex-col" style={{ width: open - 1 }}>
            <ActiveSessions />
          </div>
        </Activity>
        <Activity mode={left === 'agents' && shut ? 'visible' : 'hidden'}>
          <div className="flex min-h-0 w-[51px] flex-1 flex-col">
            <FoldedAgents />
          </div>
        </Activity>
        <div
          hidden={left !== 'projects'}
          className="flex min-h-0 flex-1 flex-col"
          style={{ width: (shut ? SHUT_WIDTH : open) - 1 }}
        >
          <ProjectsRail thin={shut} />
        </div>
        <div className={`mt-auto flex-none px-3 pt-1.5 pb-2.5 ${agents ? 'border-t border-line' : ''}`}>
          <SettingsMenu onOverlay={onOverlay} />
        </div>
      </nav>
      {shut ? null : <Edge tab={left} width={open} drag={drag} onDrag={setDrag} />}
    </div>
  )
}
