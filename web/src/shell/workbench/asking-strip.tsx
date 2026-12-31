// Over the foot of the Agents list: those that ask and are out of sight, past an end of the list or
// folded away, for none to wait unseen. Pressing it goes to the first of them, unfolding what it is
// in. It lies over the list, moving no row; the list keeps room under its last row for it.

import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useI18n } from '../../core/i18n'
import { openAgentFolds } from '../../core/prefs'
import { type Ask, type Sight, sightOf } from '../../model/agent-listing'

type Props = {
  /** Those of the list that ask, in its order. */
  asks: Ask[]
  nameOf: (key: string) => string
  /** The list, which scrolls; the row of each has its key as `data-agent`. */
  listRef: RefObject<HTMLDivElement | null>
  /** How much of the list's top what stays there covers, in pixels. */
  covered: number
  /** In a rail: only how many, and which way. */
  narrow?: boolean
}

const rowOf = (list: HTMLElement, key: string) => list.querySelector(`[data-agent="${CSS.escape(key)}"]`)

/** Scrolls the list alone, for the row to be in its middle, and puts the focus on it, as the strip it
 * was on may go. */
function goTo(list: HTMLElement, row: Element) {
  const from = list.getBoundingClientRect()
  const { top, height } = row.getBoundingClientRect()
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches
  list.scrollBy({
    top: top - from.top - (from.height - height) / 2,
    behavior: still ? 'auto' : 'smooth',
  })
  // In a team folded to its stack, the stack's button has the focus.
  const seat = row.closest('[inert]')?.parentElement ?? row
  seat.querySelector('button')?.focus({ preventScroll: true })
}

export function AskingStrip({ asks, nameOf, listRef, covered, narrow = false }: Props) {
  const t = useI18n()
  const [sights, setSights] = useState<Readonly<Record<string, Sight>>>({})
  // The one to go to once its folds are open.
  const target = useRef<string>(undefined)

  const measure = () => {
    const list = listRef.current
    if (!list) return
    const { top, bottom } = list.getBoundingClientRect()
    const span = { top: top + covered, bottom }
    const found = Object.fromEntries(
      asks.map(({ key }) => [key, sightOf(rowOf(list, key)?.getBoundingClientRect(), span)]),
    )
    setSights(was => {
      const keys = Object.keys(found)
      const same = keys.length === Object.keys(was).length && keys.every(key => was[key] === found[key])
      return same ? was : found
    })
  }
  const latest = useRef(measure)

  // Whatever is drawn anew may move a row.
  useLayoutEffect(() => {
    latest.current = measure
    measure()
    const list = listRef.current
    const key = target.current
    if (!list || !key) return
    const row = rowOf(list, key)
    if (row) goTo(list, row)
    if (row || !asks.some(a => a.key === key)) target.current = undefined
  })
  useEffect(() => {
    const list = listRef.current
    if (!list) return
    const look = () => latest.current()
    const observer = new ResizeObserver(look)
    observer.observe(list)
    list.addEventListener('scroll', look, { passive: true })
    // A team that slid open has moved the rows after it.
    list.addEventListener('transitionend', look)
    return () => {
      observer.disconnect()
      list.removeEventListener('scroll', look)
      list.removeEventListener('transitionend', look)
    }
  }, [listRef])

  const hidden = asks.filter(({ key }) => (sights[key] ?? 'shown') !== 'shown')
  const [first] = hidden
  if (!first) return null
  const sight = sights[first.key]
  const go = () => {
    const list = listRef.current
    const row = list && rowOf(list, first.key)
    if (row) return goTo(list, row)
    target.current = first.key
    openAgentFolds(first.folds)
  }
  const names = hidden.map(a => nameOf(a.key)).join(t('agentShare.and'))
  if (narrow) {
    const label = `${t('active.unseen', { n: hidden.length })} · ${names}`
    return (
      <button
        type="button"
        aria-label={label}
        title={label}
        onClick={go}
        className="absolute inset-x-1.5 bottom-1.5 z-[4] h-6 cursor-pointer rounded-[7px] border border-ask-line bg-ask p-0 font-mono text-[11px] font-semibold text-warn shadow-[0_4px_14px_rgb(0_0_0/0.16)] hover:border-warn focus-visible:outline-2 focus-visible:outline-accent"
      >
        {sight === 'folded' ? '›' : sight === 'above' ? '↑' : '↓'} {hidden.length}
      </button>
    )
  }
  return (
    <button
      type="button"
      onClick={go}
      className="absolute right-3.5 bottom-3 left-3.5 z-[4] flex h-8 cursor-pointer items-center gap-2 rounded-[7px] border border-ask-line bg-ask px-2.5 text-left text-[12.5px] text-text shadow-[0_4px_14px_rgb(0_0_0/0.16)] hover:border-warn focus-visible:outline-2 focus-visible:outline-accent"
    >
      <b className="flex-none font-semibold text-warn">{t('active.unseen', { n: hidden.length })}</b>
      <span className="min-w-0 flex-1 truncate">{names}</span>
      <span className="flex-none text-muted">
        {sight === 'folded' ? t('active.unfold') : `${sight === 'above' ? '↑' : '↓'} ${t('active.goSee')}`}
      </span>
    </button>
  )
}
