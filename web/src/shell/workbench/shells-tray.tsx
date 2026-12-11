// Sticky-bottom collapsible tray for a project's plain shells: keeps the main Sessions list focused
// on agents while giving running vs idle visibility, denoised titles, instant close for idle shells
// and safe one-click idle cleanup with pre-close re-verification.

import { ChevronRight, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, type To } from 'react-router'
import { errorText, useI18n } from '../../core/i18n'
import { useSpace } from '../../core/space'
import { Marked } from '../../features/session/session-row'
import { closePane, FOREGROUND_METHOD, PROCESSES_METHOD, type Shell } from '../../model/herdr'
import type { Project } from '../../model/projects'
import { probeShells, runWithLimit, type ShellActivity, type ShellDisplay } from '../../model/shells'
import { sessionTabId, withTerminal } from '../../model/tabs'

const CLOSE_CONCURRENCY = 6
const NOTICE_MS = 2_600

/** Probes foreground activity for a project's plain shells when the pane set changes or the tray
 * expands. Keeps last known entries while a probe is in flight, then replaces the map wholesale so
 * panes omitted or failing on a later probe safely revert to `unknown`. */
export function useShellActivities(
  mid: string,
  paneIds: readonly string[],
  online: boolean,
  capsMethods: readonly string[],
  refreshToken: number,
): {
  activities: Record<string, ShellActivity>
  applyProbe: (probedIds: readonly string[], fresh: Record<string, ShellActivity>) => void
} {
  const { call } = useSpace()
  const [activities, setActivities] = useState<Record<string, ShellActivity>>({})
  const seqRef = useRef(0)
  const sortedKey = [...paneIds].sort().join('\0')
  const capsKey = `${capsMethods.includes(FOREGROUND_METHOD)}:${capsMethods.includes(PROCESSES_METHOD)}`
  const prevMidRef = useRef(mid)

  useEffect(() => {
    if (prevMidRef.current !== mid) {
      prevMidRef.current = mid
      setActivities({})
    }
  }, [mid])

  // biome-ignore lint/correctness/useExhaustiveDependencies: keyed by sorted pane IDs, capability flags and refreshToken to avoid redundant RPCs on identical 15s shell polls.
  useEffect(() => {
    if (!sortedKey) {
      setActivities({})
      return
    }
    if (!online) return
    const ids = sortedKey.split('\0')
    const seq = ++seqRef.current
    let cancelled = false
    probeShells(call, mid, ids, capsMethods)
      .then(found => {
        if (cancelled || seq !== seqRef.current) return
        setActivities(found)
      })
      .catch((err: unknown) => {
        console.warn('could not probe shell foreground state', mid, err)
      })
    return () => {
      cancelled = true
    }
  }, [call, mid, online, sortedKey, capsKey, refreshToken])

  const applyProbe = (probedIds: readonly string[], fresh: Record<string, ShellActivity>) => {
    setActivities(prev => {
      const next = { ...prev }
      for (const id of probedIds) {
        const entry = fresh[id]
        if (entry) next[id] = entry
        else delete next[id]
      }
      return next
    })
  }

  return { activities, applyProbe }
}

type ShellRowProps = {
  d: ShellDisplay
  needle: string
  online: boolean
  closing: boolean
  link: { shown: boolean; to: To; onKeep: () => void }
  onClose: () => void
}

function ShellTrayRow({ d, needle, online, closing, link, onClose }: ShellRowProps) {
  const t = useI18n()
  const isRunning = d.activity.state === 'running'
  const isIdle = d.activity.state === 'idle'
  const closeLabel = isIdle ? t('shells.closeIdle') : t('shells.closeRunning')
  return (
    <div className={`group relative mb-px ${closing ? 'opacity-50' : ''}`}>
      <Link
        to={link.to}
        title={d.tooltip}
        onDoubleClick={link.onKeep}
        aria-current={link.shown ? 'page' : undefined}
        className={`flex min-w-0 items-center gap-2 rounded-[6px] py-1 pr-7 pl-2 text-inherit no-underline transition-colors duration-75 hover:bg-hover active:bg-press focus-visible:outline-2 focus-visible:outline-accent ${link.shown ? 'bg-selected' : ''}`}
      >
        <span aria-hidden className="grid size-3.5 flex-none place-items-center">
          {isRunning ? (
            <span className="size-1.5 rounded-full bg-ok shadow-[0_0_0_2px_color-mix(in_srgb,var(--ok)_22%,transparent)]" />
          ) : (
            <span className="size-1.5 rounded-[1.5px] border border-faint/70" />
          )}
        </span>
        <span className="flex min-w-0 flex-1 items-baseline gap-1.5">
          <span
            className={`min-w-0 truncate leading-[18px] ${
              d.mono ? 'font-mono text-[12px]' : 'text-[12.5px]'
            } ${isRunning ? 'font-medium text-text' : isIdle ? 'text-muted' : 'text-text'}`}
          >
            <Marked text={d.primary} needle={needle} />
          </span>
          {d.exitedAgent ? (
            <span className="flex-none rounded bg-hover px-1 text-[10px] leading-[15px] text-faint">
              <Marked text={t('shells.exitedAgent', { agent: d.exitedAgent })} needle={needle} />
            </span>
          ) : null}
          {d.branch ? (
            <span className="max-w-20 flex-none truncate rounded bg-hover px-1 font-mono text-[10px] leading-[15px] text-faint">
              <Marked text={d.branch} needle={needle} />
            </span>
          ) : null}
          {d.subDir ? (
            <span className="max-w-20 flex-none truncate rounded bg-hover px-1 font-mono text-[10px] leading-[15px] text-faint">
              <Marked text={d.subDir} needle={needle} />
            </span>
          ) : null}
        </span>
        <span className="flex-none font-mono text-[10.5px] text-faint">
          <Marked text={d.shell.paneId} needle={needle} />
        </span>
      </Link>
      {online ? (
        <button
          type="button"
          disabled={closing}
          onClick={onClose}
          title={closeLabel}
          aria-label={closeLabel}
          className="absolute top-1/2 right-1 grid size-[22px] -translate-y-1/2 cursor-pointer place-items-center rounded-[5px] border-0 bg-transparent p-0 text-faint opacity-0 transition-opacity duration-75 group-hover:opacity-100 group-focus-within:opacity-100 hover:bg-end hover:text-danger focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-default [@media(hover:none)]:opacity-100"
        >
          <X size={12} />
        </button>
      ) : null}
    </div>
  )
}

type Props = {
  project: Project
  displays: ShellDisplay[]
  matched: ShellDisplay[]
  needle: string
  shown: string | undefined
  capsMethods: readonly string[]
  expanded: boolean
  onToggleExpanded: (next: boolean) => void
  onFreshProbe: (probedIds: readonly string[], fresh: Record<string, ShellActivity>) => void
  rowLink: (id: string, query: string) => { shown: boolean; to: To; onKeep: () => void }
  onCloseTab: (id: string, active: boolean) => void
  onEndRunning: (shell: Shell, name: string, command?: string) => void
}

export function ShellsTray({
  project,
  displays,
  matched,
  needle,
  shown,
  capsMethods,
  expanded,
  onToggleExpanded,
  onFreshProbe,
  rowLink,
  onCloseTab,
  onEndRunning,
}: Props) {
  const t = useI18n()
  const space = useSpace()
  const [confirmClean, setConfirmClean] = useState(false)
  const [cleaning, setCleaning] = useState(false)
  const [closingIds, setClosingIds] = useState<ReadonlySet<string>>(() => new Set())
  const [error, setError] = useState<string>()
  const [notice, setNotice] = useState<string>()
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const shownRef = useRef(shown)
  shownRef.current = shown
  const mountedRef = useRef(true)

  const flashNotice = (msg: string) => {
    setNotice(msg)
    clearTimeout(noticeTimerRef.current)
    noticeTimerRef.current = setTimeout(() => setNotice(undefined), NOTICE_MS)
  }

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      clearTimeout(noticeTimerRef.current)
    }
  }, [])

  const allIdle = displays.filter(d => d.activity.state === 'idle')
  const allRunning = displays.filter(d => d.activity.state === 'running')
  const idleCount = allIdle.length

  useEffect(() => {
    if (idleCount === 0 || !project.online || needle) setConfirmClean(false)
  }, [idleCount, project.online, needle])

  const closeTabsOrdered = (paneIds: string[]) => {
    const activeShown = shownRef.current
    let closeShownId: string | undefined
    for (const paneId of paneIds) {
      const id = sessionTabId(project.mid, paneId)
      if (id === activeShown) closeShownId = id
      else onCloseTab(id, false)
    }
    // Close the active tab last so `nextShown` never picks a sibling closed in the same batch;
    // when unmounted (user switched projects), close without navigating back to the old project.
    if (closeShownId) onCloseTab(closeShownId, mountedRef.current)
  }

  const closeIdleOne = async (shell: Shell) => {
    if (cleaning || closingIds.has(shell.paneId)) return
    setError(undefined)
    setClosingIds(prev => new Set(prev).add(shell.paneId))
    try {
      await closePane(space.call, project.mid, shell.paneId)
      closeTabsOrdered([shell.paneId])
      void space.refreshShells(project.mid)
      flashNotice(t('shells.closedOne', { pane: shell.paneId }))
    } catch (err) {
      setError(errorText(t, err))
    } finally {
      setClosingIds(prev => {
        const next = new Set(prev)
        next.delete(shell.paneId)
        return next
      })
    }
  }

  const cleanIdleAll = async () => {
    if (cleaning) return
    const candidates = allIdle.map(d => d.shell.paneId).filter(id => !closingIds.has(id))
    if (!candidates.length) {
      setConfirmClean(false)
      return
    }
    setCleaning(true)
    setError(undefined)
    try {
      // Re-verify foreground processes right before closing so newly active shells are spared.
      const fresh = await probeShells(space.call, project.mid, candidates, capsMethods)
      onFreshProbe(candidates, fresh)
      const targets = candidates.filter(id => fresh[id]?.state === 'idle')
      const skipped = candidates.length - targets.length
      if (!targets.length) {
        setConfirmClean(false)
        flashNotice(t('shells.cleanedNone'))
        void space.refreshShells(project.mid)
        return
      }
      const settled = await runWithLimit(targets, CLOSE_CONCURRENCY, paneId =>
        closePane(space.call, project.mid, paneId),
      )
      const closed: string[] = []
      let failed = 0
      settled.forEach((res, i) => {
        if (res.status === 'fulfilled') closed.push(targets[i] as string)
        else failed++
      })
      if (closed.length) closeTabsOrdered(closed)
      await space.refreshShells(project.mid)
      setConfirmClean(false)
      if (closed.length >= displays.length) onToggleExpanded(false)
      if (failed > 0) flashNotice(t('shells.cleanedFailed', { closed: closed.length, failed }))
      else if (skipped > 0) flashNotice(t('shells.cleanedSkipped', { closed: closed.length, skipped }))
      else flashNotice(t('shells.cleaned', { n: closed.length }))
    } catch (err) {
      setError(errorText(t, err))
    } finally {
      setCleaning(false)
    }
  }

  const hidden = displays.length === 0 || (!!needle && matched.length === 0)
  if (hidden) {
    return notice ? (
      <div className="flex-none border-t border-line bg-raised px-3 py-1.5 text-[11.5px] text-muted">
        {notice}
      </div>
    ) : null
  }

  const isOpen = expanded || (!!needle && matched.length > 0)
  const matchedRunning = matched.filter(d => d.activity.state === 'running')
  const matchedIdle = matched.filter(d => d.activity.state === 'idle')
  const matchedUnknown = matched.filter(d => d.activity.state === 'unknown')
  const exitedIdleCount = allIdle.filter(d => d.exitedAgent).length
  const runningHeaderCount = needle ? matchedRunning.length : allRunning.length

  const renderRow = (d: ShellDisplay) => (
    <ShellTrayRow
      key={d.shell.paneId}
      d={d}
      needle={needle}
      online={project.online}
      closing={cleaning || closingIds.has(d.shell.paneId)}
      link={rowLink(sessionTabId(d.shell.mid, d.shell.paneId), withTerminal('', true))}
      onClose={() => {
        if (d.activity.state === 'idle') {
          void closeIdleOne(d.shell)
        } else {
          onEndRunning(d.shell, d.primary, d.activity.state === 'running' ? d.activity.command : undefined)
        }
      }}
    />
  )

  return (
    <section className="flex max-h-[48%] min-h-0 flex-none flex-col border-t border-line bg-raised">
      <div className="flex h-9 flex-none items-center gap-1.5 pr-2 pl-2.5 select-none">
        <button
          type="button"
          aria-expanded={isOpen}
          onClick={() => {
            if (needle) return
            const next = !expanded
            onToggleExpanded(next)
            if (!next) setConfirmClean(false)
          }}
          className={`flex h-7 min-w-0 flex-1 items-center gap-1.5 rounded-[6px] border-0 bg-transparent px-1 text-left transition-colors duration-75 focus-visible:outline-2 focus-visible:outline-accent ${needle ? 'cursor-default' : 'cursor-pointer hover:bg-hover'}`}
        >
          <ChevronRight
            size={12}
            className={`flex-none text-faint transition-transform duration-150 ${isOpen ? 'rotate-90' : ''}`}
          />
          <span className="text-xs font-semibold text-muted">{t('sessions.shells')}</span>
          <span className="rounded-full bg-hover px-1.5 font-mono text-[11px] leading-[17px] text-faint">
            {matched.length}
          </span>
          {runningHeaderCount > 0 ? (
            <span className="ml-0.5 inline-flex items-center gap-1 truncate text-[11px] text-ok">
              <span aria-hidden className="size-[5px] flex-none rounded-full bg-ok" />
              {t('shells.runningCount', { n: runningHeaderCount })}
            </span>
          ) : null}
        </button>
        {idleCount > 0 && project.online && !needle ? (
          <button
            type="button"
            disabled={cleaning}
            onClick={() => setConfirmClean(v => !v)}
            className="h-6 flex-none cursor-pointer rounded-[6px] border border-line bg-side px-2 text-[11.5px] whitespace-nowrap text-muted transition-colors duration-75 hover:border-end-line hover:bg-end hover:text-danger focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-default disabled:opacity-60"
          >
            {t('shells.cleanIdle', { n: idleCount })}
          </button>
        ) : null}
      </div>

      {confirmClean && idleCount > 0 && !needle ? (
        <div className="mx-2 mb-1.5 flex-none rounded-lg border border-end-line bg-end px-2.5 py-2 text-xs leading-[1.45]">
          <p className="m-0 font-medium text-text">{t('shells.cleanConfirmTitle', { n: idleCount })}</p>
          <p className="mt-0.5 mb-2 text-[11.5px] text-muted">
            {exitedIdleCount > 0 ? t('shells.cleanConfirmExited', { n: exitedIdleCount }) : null}
            {allRunning.length > 0
              ? t('shells.cleanConfirmKeep', { n: allRunning.length })
              : t('shells.cleanConfirmKeepNone')}
          </p>
          <div className="flex justify-end gap-1.5">
            <button
              type="button"
              disabled={cleaning}
              onClick={() => setConfirmClean(false)}
              className="h-6 cursor-pointer rounded-[6px] border border-line-strong bg-raised px-2.5 text-[11.5px] text-muted hover:bg-hover hover:text-text disabled:cursor-default disabled:opacity-60"
            >
              {t('shells.cleanCancel')}
            </button>
            <button
              type="button"
              disabled={cleaning}
              onClick={() => void cleanIdleAll()}
              className="h-6 cursor-pointer rounded-[6px] border-0 bg-danger px-2.5 text-[11.5px] font-medium text-accent-ink hover:brightness-95 disabled:cursor-default disabled:opacity-60"
            >
              {cleaning ? t('shells.cleaning') : t('shells.cleanConfirmAction', { n: idleCount })}
            </button>
          </div>
        </div>
      ) : null}

      {error ? <p className="m-0 px-3 pb-1.5 text-[11.5px] text-danger">{error}</p> : null}
      {notice && !error ? <p className="m-0 px-3 pb-1.5 text-[11.5px] text-muted">{notice}</p> : null}

      {isOpen ? (
        <div className="min-h-0 flex-1 overflow-auto border-t border-line bg-side px-1.5 pt-0.5 pb-1.5">
          {matchedRunning.length > 0 ? (
            <div>
              <div className="flex items-center justify-between px-2 pt-1.5 pb-0.5 text-[10.5px] font-semibold tracking-[0.02em] text-faint">
                <span>
                  {t('shells.running')} · {matchedRunning.length}
                </span>
              </div>
              {matchedRunning.map(renderRow)}
            </div>
          ) : null}
          {matchedIdle.length > 0 ? (
            <div>
              <div className="flex items-center justify-between px-2 pt-1.5 pb-0.5 text-[10.5px] font-semibold tracking-[0.02em] text-faint">
                <span>
                  {t('shells.idle')} · {matchedIdle.length}
                </span>
                {project.online ? <span className="font-normal">{t('shells.idleHint')}</span> : null}
              </div>
              {matchedIdle.map(renderRow)}
            </div>
          ) : null}
          {matchedUnknown.length > 0 ? (
            <div>
              <div className="flex items-center justify-between px-2 pt-1.5 pb-0.5 text-[10.5px] font-semibold tracking-[0.02em] text-faint">
                <span>
                  {t('shells.unknown')} · {matchedUnknown.length}
                </span>
              </div>
              {matchedUnknown.map(renderRow)}
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  )
}
