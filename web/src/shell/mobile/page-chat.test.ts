import { afterEach, describe, expect, test } from 'vitest'
import { isNearBottom, viewportHeightOf } from '../../features/session/use-chat-follow'
import { clearSavedScroll, initialPageScroll, readSavedScroll, writeSavedScroll } from './page-chat'

function withGlobals(patch: Record<string, unknown>, run: () => void) {
  const prev = new Map<string, PropertyDescriptor | undefined>()
  for (const [k, v] of Object.entries(patch)) {
    prev.set(k, Object.getOwnPropertyDescriptor(globalThis, k))
    Object.defineProperty(globalThis, k, { configurable: true, writable: true, value: v })
  }
  try {
    run()
  } finally {
    for (const [k, desc] of prev) {
      if (desc) Object.defineProperty(globalThis, k, desc)
      else delete (globalThis as Record<string, unknown>)[k]
    }
  }
}

function fakeStorage() {
  const map = new Map<string, string>()
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v)
    },
    removeItem: (k: string) => {
      map.delete(k)
    },
  }
}

describe('mobile chat scroll restoration', () => {
  afterEach(() => {
    delete (globalThis as Record<string, unknown>).sessionStorage
  })

  test('restores saved unpinned reading spot on reload/back (same navKey), starts at bottom on re-enter (new navKey)', () => {
    const saved = { top: 3000, pinned: false, navKey: '5bx30qgw' }
    // iOS reload after screen-off or history back keeps the same React Router location.key.
    expect(initialPageScroll(saved, '5bx30qgw')).toEqual({ pinned: false, restoreTop: 3000 })
    // Re-entering the same session from Home / Tasks / Inbox creates a new PUSH location.key.
    expect(initialPageScroll(saved, 'newPushKey')).toEqual({ pinned: true, restoreTop: undefined })
    // A session left pinned at the bottom stays pinned on reload too.
    expect(initialPageScroll({ top: 9000, pinned: true, navKey: '5bx30qgw' }, '5bx30qgw')).toEqual({
      pinned: true,
      restoreTop: undefined,
    })
    // Cold open with no saved spot starts pinned at the bottom.
    expect(initialPageScroll(undefined, 'default')).toEqual({ pinned: true, restoreTop: undefined })
  })

  test('readSavedScroll / writeSavedScroll / clearSavedScroll round-trip and reject malformed data', () => {
    const storage = fakeStorage()
    withGlobals({ sessionStorage: storage }, () => {
      expect(readSavedScroll('m1/w1:p1')).toBeUndefined()
      writeSavedScroll('m1/w1:p1', { top: 1234, pinned: false, navKey: 'k1' })
      expect(readSavedScroll('m1/w1:p1')).toEqual({ top: 1234, pinned: false, navKey: 'k1' })
      clearSavedScroll('m1/w1:p1')
      expect(readSavedScroll('m1/w1:p1')).toBeUndefined()

      storage.setItem('isbell.chatScroll:m1/w1:p1', '{not json')
      expect(readSavedScroll('m1/w1:p1')).toBeUndefined()
      storage.setItem('isbell.chatScroll:m1/w1:p1', JSON.stringify({ top: -10, pinned: false, navKey: 'k1' }))
      expect(readSavedScroll('m1/w1:p1')).toBeUndefined()
    })
  })

  test('isNearBottom uses window.innerHeight for documentElement so Safari dynamic toolbar mismatch does not false-pin', () => {
    // Simulate iOS Safari: documentElement.clientHeight is 844 (large viewport), while visible
    // window.innerHeight with toolbar is 720. User scrolled 100px up from the bottom (max = 4280 -> at 4180).
    // Old code used el.clientHeight (844): 5000 - 4180 - 844 = -24 < 24 -> FALSELY pinned!
    // Fixed code uses window.innerHeight (720): 5000 - 4180 - 720 = 100 >= 24 -> NOT pinned.
    const docEl = { scrollHeight: 5000, scrollTop: 4180, clientHeight: 844 } as HTMLElement
    const body = {} as HTMLElement
    withGlobals(
      {
        document: { documentElement: docEl, body },
        window: { scrollY: 4180, innerHeight: 720 },
      },
      () => {
        expect(viewportHeightOf(docEl)).toBe(720)
        expect(isNearBottom(docEl)).toBe(false)
      },
    )

    // For an inner scroller (desktop Chat), clientHeight and scrollTop are still used directly.
    const inner = { scrollHeight: 5000, scrollTop: 4180, clientHeight: 800 } as HTMLElement
    withGlobals(
      {
        document: { documentElement: docEl, body },
        window: { scrollY: 0, innerHeight: 720 },
      },
      () => {
        expect(viewportHeightOf(inner)).toBe(800)
        expect(isNearBottom(inner)).toBe(true)
      },
    )
  })
})
