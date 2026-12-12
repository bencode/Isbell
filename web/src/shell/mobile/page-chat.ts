// A chat that scrolls with the page on a phone: it goes back to its place as it shows again or
// after iOS reloads the page from behind a locked screen, opens at its end when entered anew, and
// stays where it is as earlier turns come in above.

import { useCallback, useEffect, useLayoutEffect, useRef } from 'react'
import { useLocation } from 'react-router'
import type { ChatLog } from '../../core/chat-log'
import { useChatFollow } from '../../features/session/use-chat-follow'

const PAGE = { current: typeof document === 'undefined' ? null : document.documentElement }
const STORAGE_PREFIX = 'isbell.chatScroll:'
/** How long programmatic restores (reload, Activity show, wake) ignore non-user scroll events so
 * clamped layouts or delayed iOS Safari wake resets cannot overwrite `place` or `pinned`. */
const RESTORE_GUARD_MS = 400
const WAKE_SETTLE_MS = 150

export type SavedPageScroll = { top: number; pinned: boolean; navKey: string }

type ScrollHold = { mode: 'top'; top: number; until: number } | { mode: 'end'; until: number }

export function readSavedScroll(key: string): SavedPageScroll | undefined {
  try {
    const raw = sessionStorage.getItem(`${STORAGE_PREFIX}${key}`)
    if (!raw) return undefined
    const parsed = JSON.parse(raw) as Partial<SavedPageScroll> | null
    if (
      typeof parsed?.top === 'number' &&
      Number.isFinite(parsed.top) &&
      parsed.top >= 0 &&
      typeof parsed.pinned === 'boolean' &&
      typeof parsed.navKey === 'string'
    ) {
      return { top: parsed.top, pinned: parsed.pinned, navKey: parsed.navKey }
    }
  } catch {
    // Ignore unavailable or malformed sessionStorage.
  }
  return undefined
}

export function writeSavedScroll(key: string, value: SavedPageScroll) {
  try {
    sessionStorage.setItem(`${STORAGE_PREFIX}${key}`, JSON.stringify(value))
  } catch {
    // Ignore quota or privacy-mode storage errors.
  }
}

export function clearSavedScroll(key: string) {
  try {
    sessionStorage.removeItem(`${STORAGE_PREFIX}${key}`)
  } catch {
    // Ignore storage errors.
  }
}

/** Decides initial scroll behavior on mount: same `navKey` (iOS reload after screen-off, history
 * back, or remount on the same entry) restores an unpinned reading spot; any new `navKey`
 * (entering or re-entering a session) starts pinned at the latest message. */
export function initialPageScroll(
  saved: SavedPageScroll | undefined,
  navKey: string,
): { pinned: boolean; restoreTop: number | undefined; stale: boolean } {
  if (saved && saved.navKey === navKey && !saved.pinned) {
    return { pinned: false, restoreTop: saved.top, stale: false }
  }
  return { pinned: true, restoreTop: undefined, stale: !!saved && saved.navKey !== navKey }
}

/** Reads the latest `history.state.key` when still on `expectedPath` (so a same-path `replace: true`
 * navigation like Chat -> Terminal records its new key synchronously in layout cleanup), else keeps
 * `fallback` so leaving for another route never pollutes this session's entry. */
export function navKeyForPath(expectedPath: string, fallback: string): string {
  if (typeof window === 'undefined' || window.location.pathname !== expectedPath) return fallback
  const stateKey = (window.history.state as { key?: unknown } | null)?.key
  return typeof stateKey === 'string' && stateKey ? stateKey : fallback
}

const pageUnlocked = () => document.documentElement.dataset.scroll !== 'locked'

export function usePageChat(log: ChatLog, asking: boolean, storageKey: string, ready = !!log.turns) {
  const { key: navKey, pathname } = useLocation()
  const navKeyRef = useRef(navKey)
  navKeyRef.current = navKey
  const pathnameRef = useRef(pathname)
  pathnameRef.current = pathname

  const initRef = useRef<{ pinned: boolean; restoreTop: number | undefined; stale: boolean } | null>(null)
  if (initRef.current === null) {
    initRef.current = initialPageScroll(readSavedScroll(storageKey), navKey)
  }

  const place = useRef(initRef.current.restoreTop ?? 0)
  const restoring = useRef<number | undefined>(initRef.current.restoreTop)
  const staleRef = useRef(initRef.current.stale)
  // Mirrors follow.isPinned() so Effect 1 (before useChatFollow) knows whether to restore `place`.
  const pinnedRef = useRef(initRef.current.pinned)
  // Active while a programmatic restore or background-wake settle is in flight; cleared on user input.
  const holdRef = useRef<ScrollHold | null>(null)

  const armHold = useCallback((hold: ScrollHold) => {
    holdRef.current = hold
  }, [])

  // Clear any stale entry from an earlier visit only once committed & visible (never during render).
  useEffect(() => {
    if (!staleRef.current) return
    staleRef.current = false
    clearSavedScroll(storageKey)
  }, [storageKey])

  // Put back as the chat shows again from behind Terminal/Files (`<Activity>`), or once the record
  // finishes loading after an iOS reload, before `useChatFollow` runs.
  useLayoutEffect(() => {
    if (!ready) return
    if (restoring.current !== undefined) {
      const target = restoring.current
      restoring.current = undefined
      place.current = target
      armHold({ mode: 'top', top: target, until: Date.now() + RESTORE_GUARD_MS })
      window.scrollTo(0, target)
      return
    }
    if (!pinnedRef.current) {
      armHold({ mode: 'top', top: place.current, until: Date.now() + RESTORE_GUARD_MS })
      window.scrollTo(0, place.current)
    }
  }, [ready, armHold])

  const syncPlace = useCallback(() => {
    const top = window.scrollY
    place.current = top
    pinnedRef.current = true
    writeSavedScroll(storageKey, { top, pinned: true, navKey: navKeyRef.current })
  }, [storageKey])

  const follow = useChatFollow(PAGE, log, asking, {
    initialPinned: initRef.current.pinned,
    onAutoScroll: syncPlace,
    observe: true,
    canAutoScroll: pageUnlocked,
  })
  const { onScrolled, isPinned, pinToEnd } = follow
  pinnedRef.current = isPinned()

  // Keep the saved entry's navKey current when replace navigations (e.g. stripping `?from=new` or
  // unpinning `?m=`) change `location.key` while this chat stays visible.
  useEffect(() => {
    if (!ready || restoring.current !== undefined) return
    writeSavedScroll(storageKey, { top: place.current, pinned: isPinned(), navKey })
  }, [navKey, ready, storageKey, isPinned])

  // Attached in a layout effect so `<Activity mode="hidden">` removes listeners synchronously before
  // PhoneTerminal (`data-scroll="locked"`) or PhoneFiles (`scrollTo(0, 0)`) changes scroll, and
  // persists any same-path replace `navKey` (Chat -> Terminal) before effects are suppressed.
  useLayoutEffect(() => {
    if (!ready) return
    let rafId: number | undefined
    let settleTimer: ReturnType<typeof setTimeout> | undefined

    const cancelFollowUps = () => {
      if (rafId !== undefined) cancelAnimationFrame(rafId)
      rafId = undefined
      if (settleTimer !== undefined) clearTimeout(settleTimer)
      settleTimer = undefined
    }

    const isHolding = () => {
      const hold = holdRef.current
      if (!hold) return false
      if (Date.now() >= hold.until) {
        holdRef.current = null
        return false
      }
      return true
    }

    const applyHold = () => {
      const hold = holdRef.current
      if (!hold || document.visibilityState !== 'visible' || !pageUnlocked()) return
      if (Date.now() >= hold.until) {
        holdRef.current = null
        return
      }
      if (hold.mode === 'end') {
        pinToEnd()
      } else if (Math.abs(window.scrollY - hold.top) > 2) {
        window.scrollTo(0, hold.top)
      }
    }

    const scheduleRestoreFollowUps = () => {
      cancelFollowUps()
      rafId = requestAnimationFrame(() => {
        rafId = undefined
        applyHold()
      })
      settleTimer = setTimeout(() => {
        settleTimer = undefined
        applyHold()
      }, WAKE_SETTLE_MS)
    }

    const canTrack = () =>
      document.visibilityState === 'visible' &&
      pageUnlocked() &&
      restoring.current === undefined &&
      !isHolding()

    const persist = (keyOverride?: string) => {
      const pinned = isPinned()
      pinnedRef.current = pinned
      writeSavedScroll(storageKey, { top: place.current, pinned, navKey: keyOverride ?? navKeyRef.current })
    }

    const onUserInput = () => {
      holdRef.current = null
      cancelFollowUps()
    }

    const scrolled = () => {
      if (!canTrack()) return
      place.current = window.scrollY
      onScrolled()
      persist()
    }

    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        // Arm hold while hidden so a scroll reset fired by WebKit on wake before `visibilitychange`
        // settles cannot overwrite `place` or `pinned`.
        armHold(
          isPinned()
            ? { mode: 'end', until: Number.POSITIVE_INFINITY }
            : { mode: 'top', top: place.current, until: Number.POSITIVE_INFINITY },
        )
        persist()
        return
      }
      if (!pageUnlocked() || restoring.current !== undefined) return
      const until = Date.now() + RESTORE_GUARD_MS
      if (isPinned()) {
        armHold({ mode: 'end', until })
        pinToEnd()
      } else {
        armHold({ mode: 'top', top: place.current, until })
        if (Math.abs(window.scrollY - place.current) > 2) window.scrollTo(0, place.current)
      }
      scheduleRestoreFollowUps()
    }

    const onPageHide = () => persist()

    // If Effect 1 just armed a restore hold (e.g. reload or Activity show), schedule rAF/settle and
    // watch body resize during the brief hold so clamped initial restores reach `target` once async
    // media/code/fonts finish laying out.
    if (isHolding()) scheduleRestoreFollowUps()
    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            if (holdRef.current?.mode === 'top') applyHold()
          })
        : undefined
    ro?.observe(document.body)

    window.addEventListener('scroll', scrolled, { passive: true })
    window.addEventListener('touchstart', onUserInput, { passive: true })
    window.addEventListener('pointerdown', onUserInput, { passive: true })
    window.addEventListener('wheel', onUserInput, { passive: true })
    window.addEventListener('keydown', onUserInput)
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pagehide', onPageHide)
    window.addEventListener('pageshow', onVisibility)
    return () => {
      cancelFollowUps()
      ro?.disconnect()
      window.removeEventListener('scroll', scrolled)
      window.removeEventListener('touchstart', onUserInput)
      window.removeEventListener('pointerdown', onUserInput)
      window.removeEventListener('wheel', onUserInput)
      window.removeEventListener('keydown', onUserInput)
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pagehide', onPageHide)
      window.removeEventListener('pageshow', onVisibility)
      // Sync same-path `replace: true` navKey (e.g. Chat -> Terminal) before `<Activity>` hides us.
      if (restoring.current === undefined) {
        persist(navKeyForPath(pathnameRef.current, navKeyRef.current))
      }
    }
  }, [ready, storageKey, onScrolled, isPinned, pinToEnd, armHold])

  // Safari does not hold the page still when turns come in above what is read, so the distance from
  // the end is held here.
  const fromEnd = useRef<number>(undefined)
  const earlier = () => {
    fromEnd.current = (PAGE.current?.scrollHeight ?? 0) - window.scrollY
    log.earlier()
  }
  useLayoutEffect(() => {
    if (fromEnd.current === undefined || log.paging) return
    const top = Math.max(0, (PAGE.current?.scrollHeight ?? 0) - fromEnd.current)
    window.scrollTo(0, top)
    place.current = window.scrollY
    writeSavedScroll(storageKey, { top: place.current, pinned: isPinned(), navKey: navKeyRef.current })
    fromEnd.current = undefined
  }, [log.paging, storageKey, isPinned])

  return { follow, earlier }
}
