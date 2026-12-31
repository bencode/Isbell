// The left column's Agents folded to a rail: the same list (features/session/agent-list), as faces
// alone, in its order, with its filter and its folds. A team lies on one ground, whatever the ranks in
// it; the bar under its lead's face folds it to a stack, those that ask on top. Pressing a face looks
// at its agent, as a row does.

import { ChevronUp } from 'lucide-react'
import type { CSSProperties } from 'react'
import { RoleAvatar } from '../../components/role-avatar'
import { Tip } from '../../components/tip'
import { useI18n } from '../../core/i18n'
import { setActiveFilter, toggleAgentFold } from '../../core/prefs'
import { FILTER_DOTS, FILTER_OF, FILTERS, useAgentList } from '../../features/session/agent-list'
import { AGENT_NAMES } from '../../features/session/session-row'
import type { ListedBlock, ListedMachine } from '../../model/agent-listing'
import { laneStatus } from '../../model/projects'
import { sessionTabId, tabOf } from '../../model/tabs'
import { commandHeld } from '../../utils/command-key'
import { useKeptScroll } from '../../utils/kept-scroll'
import { AskingStrip } from './asking-strip'
import { Count, RULE, ToolButton } from './column'
import { usePeek } from './peek'
import { isTab } from './tab-kinds'

const BUTTON =
  'cursor-pointer border-0 bg-transparent p-0 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent'
const RING = 'shadow-[0_0_0_2px_var(--side),0_0_0_3.5px_var(--ring)]'
// Folded away, a member lies on its team's stack: `--i` faces of 30px and half the bar over it.
const MOVE = 'transition-[translate,scale,opacity] duration-200 ease-fold motion-reduce:transition-none'
const STACKED = 'translate-x-[-7px] translate-y-[calc(var(--i)*-30px-26px)] scale-70 opacity-0'

export function FoldedAgents() {
  const t = useI18n()
  const { peek: peeked, open, openTab, search } = usePeek()
  const onScreen = tabOf(search, isTab)
  // One looked at in a share is not in this list.
  const peek = peeked?.space ? null : peeked
  const list = useAgentList()
  const { filter, all, named, machines, roles, laneOf, placedBy, asks, nameOf } = list
  const scroll = useKeptScroll<HTMLDivElement>()

  /** Its round face, of its role or else its kind of agent. */
  const avatar = (key: string, small: boolean) => {
    const session = placedBy.get(key)?.session
    const role = roles.get(key)
    const kind = session?.kind ?? ''
    return (
      <RoleAvatar
        name={role ?? (AGENT_NAMES[kind] || kind || '·')}
        muted={!role}
        size={small ? 'xs' : 'list'}
        {...(session && !small && { status: laneStatus(session) })}
      />
    )
  }
  const face = (key: string, member?: { i: number; shut: boolean }) => {
    const placed = placedBy.get(key)
    if (!placed) return null
    const { mid, paneId } = placed.session
    const lane = FILTER_OF[laneOf.get(key) ?? 'standing']
    const state = asks(key) ? 'active.waits' : FILTERS.find(f => f.value === lane)?.label
    const label = [nameOf(key), state && t(state), placed.project.name].filter(Boolean).join(' · ')
    const ring =
      peek?.mid === mid && peek.paneId === paneId
        ? `${RING} [--ring:var(--accent)]`
        : onScreen === sessionTabId(mid, paneId)
          ? `${RING} [--ring:var(--line-strong)]`
          : ''
    return (
      <div
        key={key}
        data-agent={key}
        style={member && ({ '--i': member.i } as CSSProperties)}
        className={`relative flex-none ${member ? `h-[30px] ${MOVE} ${member.shut ? STACKED : ''}` : 'h-8'}`}
      >
        <Tip label={label} side="right">
          <button
            type="button"
            aria-label={label}
            onClick={e => (commandHeld(e) ? openTab : open)(placed)}
            className={`${BUTTON} group grid size-full place-items-center`}
          >
            <span
              className={`grid h-[29px] w-[38px] place-items-center rounded-xl ${asks(key) ? 'bg-ask shadow-[inset_0_0_0_1px_var(--ask-line)] [--row:var(--ask)]' : ''}`}
            >
              <span
                className={`rounded-full group-hover:shadow-[0_0_0_2px_var(--side),0_0_0_3.5px_var(--ring,var(--line-strong))] ${ring}`}
              >
                {avatar(key, false)}
              </span>
            </span>
          </button>
        </Tip>
      </div>
    )
  }

  /** The bar under a lead: its team's stack, or what folds it to one. */
  const bar = (block: ListedBlock, onToggle: () => void) => {
    const { lead, members, shut } = block
    const asking = members.filter(asks)
    const label = [
      lead && nameOf(lead),
      t('active.team', { n: members.length }),
      asking.length ? t('active.unseen', { n: asking.length }) : '',
    ]
    const top = [...asking, ...members.filter(key => !asks(key))].slice(0, 2)
    return (
      <Tip label={label.filter(Boolean).join(' · ')} side="right">
        <button
          type="button"
          aria-expanded={!shut}
          aria-label={label.filter(Boolean).join(' · ')}
          onClick={onToggle}
          className={`${BUTTON} flex items-center justify-center text-faint hover:text-text`}
        >
          {shut ? (
            <>
              {top.map((key, i) => (
                <span
                  key={key}
                  className={`rounded-full [&>span]:size-4 [&>span]:text-[9px] ${i ? '-ml-2.5 [&>span]:text-transparent' : 'relative z-[1]'} ${asks(key) ? 'shadow-[0_0_0_1.5px_var(--warn)]' : 'shadow-[0_0_0_1.5px_var(--row)]'}`}
                >
                  {avatar(key, true)}
                </span>
              ))}
              <Count n={asking.length} className="ml-[3px]" />
              {!asking.length && members.length > 1 ? (
                <span className="ml-1 font-mono text-[10.5px] text-muted">{members.length}</span>
              ) : null}
            </>
          ) : (
            <ChevronUp aria-hidden size={12} />
          )}
        </button>
      </Tip>
    )
  }

  const team = (block: ListedBlock) => {
    const { lead, members, shut } = block
    const fold = list.teamOf(block)
    if (!lead || !fold) return [...(lead ? [lead] : []), ...members].map(key => face(key))
    return (
      <div
        key={lead}
        className="relative my-0.5 flex-none py-px [--row:color-mix(in_srgb,var(--text)_5.5%,var(--side))] before:absolute before:inset-x-1.5 before:inset-y-px before:rounded-[14px] before:bg-(--row) before:content-['']"
      >
        {face(lead)}
        <div
          className={`relative grid overflow-clip transition-[grid-template-rows] duration-200 ease-fold motion-reduce:transition-none ${shut ? 'grid-rows-[22px_0fr]' : 'grid-rows-[22px_1fr]'}`}
        >
          {bar(block, fold.onToggle)}
          <div className="min-h-0" inert={shut}>
            {members.map((key, i) => face(key, { i, shut }))}
          </div>
        </div>
      </div>
    )
  }

  /** A machine: its dot between two rules, which folds it. */
  const machine = ({ mid, name, keys, shut }: ListedMachine) => {
    const asking = shut ? keys.filter(asks).length : 0
    const label = [name, keys.length, asking ? t('active.unseen', { n: asking }) : '']
      .filter(Boolean)
      .join(' · ')
    const look = 'flex h-[22px] w-full flex-none items-center justify-center gap-[3px]'
    const inner = (
      <>
        {/* With both numbers, the rail has no room for the rules. */}
        {asking ? null : RULE}
        <span className="size-1.5 flex-none rounded-full bg-ok" />
        {shut ? <span className="font-mono text-[10.5px] text-muted">{keys.length}</span> : null}
        {asking ? <Count n={asking} /> : RULE}
      </>
    )
    return (
      <Tip label={label} side="right">
        {all ? (
          <button
            type="button"
            aria-expanded={!shut}
            aria-label={label}
            onClick={() => toggleAgentFold(`machine:${mid}`)}
            className={`${BUTTON} ${look} hover:bg-hover`}
          >
            {inner}
          </button>
        ) : (
          <div className={look}>{inner}</div>
        )}
      </Tip>
    )
  }

  const picked = FILTERS.find(f => f.value === filter)
  return (
    <div className="relative flex min-h-0 flex-1 flex-col pt-1 [--row:var(--side)]">
      {picked && filter !== 'all' ? (
        <div className="flex flex-none justify-center pb-1">
          <ToolButton
            on
            onClick={() => setActiveFilter('all')}
            count={list.countOf(filter)}
            label={t(picked.label)}
          >
            <span aria-hidden className={`size-1.5 flex-none rounded-full ${FILTER_DOTS[filter]}`} />
          </ToolButton>
        </div>
      ) : null}
      <div
        {...scroll}
        className="flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto pb-9 [scrollbar-width:none]"
      >
        {machines.map(m => (
          <section key={m.mid} className="flex flex-none flex-col">
            {named ? machine(m) : null}
            {m.shut ? null : m.blocks.map(team)}
          </section>
        ))}
      </div>
      <AskingStrip asks={list.waiting} nameOf={nameOf} listRef={scroll.ref} covered={0} narrow />
    </div>
  )
}
