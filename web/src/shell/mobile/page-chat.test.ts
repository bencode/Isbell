import { describe, expect, it } from 'vitest'
import {
  capturePlace,
  isInPlaceReplace,
  type PageBox,
  placeKey,
  readPlace,
  restorePlace,
  type TurnNode,
  writePlace,
} from './page-chat'

function fakeStorage() {
  const map = new Map<string, string>()
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v)
    },
  }
}

/** A synthetic document of stacked turns whose `scrollIntoView` clamps `scrollTop` like a browser. */
function fakePage(turns: { id: string; top: number; height: number }[], clientHeight: number, scrollTop = 0) {
  const scrollHeight = turns.reduce((max, t) => Math.max(max, t.top + t.height), clientHeight)
  const maxScroll = Math.max(0, scrollHeight - clientHeight)
  let top = Math.max(0, Math.min(scrollTop, maxScroll))
  const page: PageBox = {
    get scrollTop() {
      return top
    },
    set scrollTop(v: number) {
      top = Math.max(0, Math.min(v, maxScroll))
    },
    scrollHeight,
    clientHeight,
  }
  const nodes: TurnNode[] = turns.map(t => ({
    dataset: { turnId: t.id },
    getBoundingClientRect: () => ({ top: t.top - top, bottom: t.top + t.height - top }),
    scrollIntoView: () => {
      page.scrollTop = t.top
    },
  }))
  return { page, nodes }
}

describe('mobile page-chat place persistence', () => {
  it('stores and reads bottom or turn+offset per location key and pathname', () => {
    const storage = fakeStorage()
    const k1 = placeKey('abc', '/s/m1/p1')
    const k2 = placeKey('def', '/s/m1/p1')
    expect(readPlace(k1, storage)).toBeUndefined()

    writePlace(k1, { bottom: true }, storage)
    expect(readPlace(k1, storage)).toEqual({ bottom: true })
    expect(readPlace(k2, storage)).toBeUndefined()

    writePlace(k1, { turn: 'step 12', top: -180 }, storage)
    expect(readPlace(k1, storage)).toEqual({ turn: 'step 12', top: -180 })
  })

  it('ignores corrupt entries and blocked sessionStorage getters safely', () => {
    const storage = fakeStorage()
    const key = placeKey('bad', '/s/m1/p1')
    storage.setItem(key, '{not json')
    expect(readPlace(key, storage)).toBeUndefined()
    storage.setItem(key, JSON.stringify({ turn: '', top: 0 }))
    expect(readPlace(key, storage)).toBeUndefined()
    storage.setItem(key, JSON.stringify({ turn: 't1', top: 'nope' }))
    expect(readPlace(key, storage)).toBeUndefined()

    // Accessing global sessionStorage itself can throw SecurityError in locked-down webviews.
    const prev = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage')
    Object.defineProperty(globalThis, 'sessionStorage', {
      configurable: true,
      get() {
        throw new Error('SecurityError')
      },
    })
    try {
      expect(readPlace(key)).toBeUndefined()
      expect(() => writePlace(key, { bottom: true })).not.toThrow()
    } finally {
      if (prev) Object.defineProperty(globalThis, 'sessionStorage', prev)
      else delete (globalThis as { sessionStorage?: Storage }).sessionStorage
    }
  })

  it('captures bottom when within 24px of end, else first turn visible below the sticky bar', () => {
    const layout = [
      { id: 't1', top: 60, height: 500 },
      { id: 't2', top: 560, height: 600 },
      { id: 't3', top: 1160, height: 600 },
    ]
    const atBottom = fakePage(layout, 700, 1050)
    expect(capturePlace(atBottom.page, atBottom.nodes, 52)).toEqual({ bottom: true })

    // At scrollTop = 530, t1 ends at rect.bottom = 30 (occluded behind a 52px bar), so t2 is anchored.
    const underBar = fakePage(layout, 700, 530)
    expect(capturePlace(underBar.page, underBar.nodes, 52)).toEqual({ turn: 't2', top: 30 })

    const midTurn2 = fakePage(layout, 700, 720)
    expect(capturePlace(midTurn2.page, midTurn2.nodes, 52)).toEqual({ turn: 't2', top: -160 })

    const atTop = fakePage(layout, 700, 0)
    expect(capturePlace(atTop.page, atTop.nodes, 52)).toEqual({ turn: 't1', top: 60 })
  })

  it('distinguishes in-place replace from push/pop even when Routes hardcodes navType to POP', () => {
    const initial = { storageKey: placeKey('k1', '/s/m1/p1'), pathname: '/s/m1/p1', idx: 2 }
    // Terminal toggle, unpin, or `?from=` strip: new location.key, same history.state.idx.
    expect(
      isInPlaceReplace(
        initial,
        { storageKey: placeKey('k2', '/s/m1/p1'), pathname: '/s/m1/p1', idx: 2 },
        'POP',
      ),
    ).toBe(true)
    // Fresh PUSH to the same session: idx increments, must not be treated as in-place replace.
    expect(
      isInPlaceReplace(
        initial,
        { storageKey: placeKey('k3', '/s/m1/p1'), pathname: '/s/m1/p1', idx: 3 },
        'POP',
      ),
    ).toBe(false)
    // POP to an earlier history entry for the same session: different idx.
    expect(
      isInPlaceReplace(
        initial,
        { storageKey: placeKey('k0', '/s/m1/p1'), pathname: '/s/m1/p1', idx: 1 },
        'POP',
      ),
    ).toBe(false)
    // Different pathname with same idx (e.g. navigate('/other', { replace: true })): not same chat.
    expect(
      isInPlaceReplace(
        initial,
        { storageKey: placeKey('k4', '/s/m1/p2'), pathname: '/s/m1/p2', idx: 2 },
        'REPLACE',
      ),
    ).toBe(false)
    // MemoryRouter / environments without history.state.idx fall back to navType === 'REPLACE'.
    const noIdx = { storageKey: placeKey('k1', '/s/m1/p1'), pathname: '/s/m1/p1', idx: undefined }
    expect(
      isInPlaceReplace(
        noIdx,
        { storageKey: placeKey('k2', '/s/m1/p1'), pathname: '/s/m1/p1', idx: undefined },
        'REPLACE',
      ),
    ).toBe(true)
    expect(
      isInPlaceReplace(
        noIdx,
        { storageKey: placeKey('k3', '/s/m1/p1'), pathname: '/s/m1/p1', idx: undefined },
        'PUSH',
      ),
    ).toBe(false)
  })

  it('restores a fresh visit or bottom anchor to the latest message', () => {
    const layout = [
      { id: 't1', top: 60, height: 500 },
      { id: 't2', top: 560, height: 1000 },
    ]
    const fresh = fakePage(layout, 700, 0)
    restorePlace(fresh.page, fresh.nodes, undefined)
    expect(fresh.page.scrollTop).toBe(860)

    const savedBottom = fakePage(layout, 700, 200)
    restorePlace(savedBottom.page, savedBottom.nodes, { bottom: true })
    expect(savedBottom.page.scrollTop).toBe(860)
  })

  it('restores a saved turn by scrollIntoView + offset even if earlier turns changed height', () => {
    const before = fakePage(
      [
        { id: 't1', top: 60, height: 500 },
        { id: 't2', top: 560, height: 800 },
        { id: 't3', top: 1360, height: 800 },
      ],
      700,
      740,
    )
    const saved = capturePlace(before.page, before.nodes, 52)
    expect(saved).toEqual({ turn: 't2', top: -180 })

    // After reload, t1 is 200px taller than before; anchor-based restore still lands on t2 at -180.
    const after = fakePage(
      [
        { id: 't1', top: 60, height: 700 },
        { id: 't2', top: 760, height: 800 },
        { id: 't3', top: 1560, height: 800 },
      ],
      700,
      1660,
    )
    restorePlace(after.page, after.nodes, saved)
    expect(after.page.scrollTop).toBe(940)
    expect(after.nodes[1]?.getBoundingClientRect().top).toBe(-180)
  })

  it('handles clamped near-bottom turn anchors and missing earlier turns', () => {
    // Turn near the bottom where scrollIntoView clamps to maxScroll (1100), then delta pulls back.
    const nearEnd = fakePage(
      [
        { id: 't1', top: 60, height: 1240 },
        { id: 't2', top: 1300, height: 500 },
      ],
      700,
      1000,
    )
    restorePlace(nearEnd.page, nearEnd.nodes, { turn: 't2', top: 300 })
    expect(nearEnd.page.scrollTop).toBe(1000)
    expect(nearEnd.nodes[1]?.getBoundingClientRect().top).toBe(300)

    // Saved turn was loaded via "Show earlier" before reload and is not in the initial tail.
    const missing = fakePage(
      [
        { id: 't4', top: 60, height: 600 },
        { id: 't5', top: 660, height: 800 },
      ],
      700,
      760,
    )
    restorePlace(missing.page, missing.nodes, { turn: 't1', top: -100 })
    expect(missing.page.scrollTop).toBe(0)
  })
})
