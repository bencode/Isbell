// A chat that scrolls with the page on a phone: it goes back to its place as it shows again or
// after iOS reloads the page from behind a locked screen, opens at its end when entered anew, and
// stays where it is as earlier turns come in above.

import { useCallback, useEffect, useLayoutEffect, useRef } from 'react'
import { useLocation } from 'react-router'
import type { ChatLog } from '../../core/chat-log'
import { useChatFollow } from '../../features/session/use-chat-follow'

const PAGE = { current: typeof document === 'undefined' ? null : document.documentElement }
const STORAGE_PREFIX = 'isbell.chatScroll:'

export type SavedPageScroll = { top: number; pinned: boolean; navKey: string }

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
): { pinned: boolean; restoreTop: number | undefined } {
  if (saved && saved.navKey === navKey && !saved.pinned) {
    return { pinned: false, restoreTop: saved.top }
  }
  return { pinned: true, restoreTop: undefined }
}

export function usePageChat(log: ChatLog, asking: boolean, storageKey: string, ready = !!log.turns) {
  const { key: navKey } = useLocation()
  const navKeyRef = useRef(navKey)
  navKeyRef.current = navKey

  const initRef = useRef<{ pinned: boolean; restoreTop: number | undefined } | null>(null)
  if (initRef.current === null) {
    const saved = readSavedScroll(storageKey)
    initRef.current = initialPageScroll(saved, navKey)
    if (saved && saved.navKey !== navKey) clearSavedScroll(storageKey)
  }

  const place = useRef(initRef.current.restoreTop ?? 0)
  const restoring = useRef<number | undefined>(initRef.current.restoreTop)
  // Mirrors follow.isPinned() so Effect 1 (before useChatFollow) knows whether to restore `place`.
  const pinnedRef = useRef(initRef.current.pinned)

  // Put back as the chat shows again from behind Terminal/Files (`<Activity>`), or once the record
  // finishes loading after an iOS reload, before `useChatFollow` runs.
  useLayoutEffect(() => {
    if (!ready) return
    if (restoring.current !== undefined) {
      const target = restoring.current
      restoring.current = undefined
      place.current = target
      window.scrollTo(0, target)
      return
    }
    if (!pinnedRef.current) {
      window.scrollTo(0, place.current)
    }
  }, [ready])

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
  })
  const { onScrolled, isPinned, pinToEnd } = follow
  pinnedRef.current = isPinned()

  // Keep the saved entry's navKey current when replace navigations (e.g. Chat <-> Terminal or
  // stripping `?from=new`) change `location.key` while this chat stays mounted.
  useEffect(() => {
    if (!ready || restoring.current !== undefined) return
    writeSavedScroll(storageKey, { top: place.current, pinned: isPinned(), navKey })
  }, [navKey, ready, storageKey, isPinned])

  // Attached in a layout effect so `<Activity mode="hidden">` removes the listener synchronously
  // before PhoneTerminal (`data-scroll="locked"`) or PhoneFiles (`scrollTo(0, 0)`) changes scroll.
  useLayoutEffect(() => {
    if (!ready) return
    const canTrack = () =>
      document.visibilityState === 'visible' &&
      document.documentElement.dataset.scroll !== 'locked' &&
      restoring.current === undefined
    const persist = () => {
      const pinned = isPinned()
      pinnedRef.current = pinned
      writeSavedScroll(storageKey, { top: place.current, pinned, navKey: navKeyRef.current })
    }
    const scrolled = () => {
      if (!canTrack()) return
      place.current = window.scrollY
      onScrolled()
      persist()
    }
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        persist()
        return
      }
      // Returning from screen-off / background: guard against iOS Safari resetting window.scrollY.
      if (!canTrack()) return
      if (isPinned()) {
        pinToEnd()
      } else if (Math.abs(window.scrollY - place.current) > 2) {
        window.scrollTo(0, place.current)
      }
    }
    const onPageHide = () => persist()
    window.addEventListener('scroll', scrolled, { passive: true })
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pagehide', onPageHide)
    window.addEventListener('pageshow', onVisibility)
    return () => {
      window.removeEventListener('scroll', scrolled)
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pagehide', onPageHide)
      window.removeEventListener('pageshow', onVisibility)
    }
  }, [ready, storageKey, onScrolled, isPinned, pinToEnd])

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
