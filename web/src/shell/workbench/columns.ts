// How wide the frame's columns are, as shares of its width the split library keeps. Only the workspace
// gives way to a column that opens, so what stands beside it keeps its width.

import type { Layout } from 'react-resizable-panels'

/** Narrow as the workspace goes, and as a column anyone may want. */
export const MAIN_MIN = 200
export const COLUMN_MIN = 100

/** How wide a column of `layout` is in a frame `total` wide. */
const widthOf = (layout: Layout, id: string, total: number) => ((layout[id] ?? 0) * total) / 100

/** `layout`, of a frame `total` wide, with a column `px` wide. */
export function withWidth(layout: Layout, id: string, px: number, total: number): Layout {
  const share = (px / total) * 100
  return { ...layout, [id]: share, main: (layout.main ?? 0) - (share - (layout[id] ?? 0)) }
}

/** How wide a column wanted at `want` opens, out of what it and the workspace have; nothing where that
 * is too little for it. */
export function roomFor(want: number, now: number, main: number): number | undefined {
  const width = Math.min(want, now + main - MAIN_MIN)
  return width < COLUMN_MIN ? undefined : width
}

/** What each right column gave the sessions, in pixels. */
export type Taken = Record<string, number>

/** `layout` with the sessions opened by hand, as wide as `want` where there is room. Where there is
 * none they open at their least, and what the workspace lacks the right columns give, the widest
 * first, none of them folding for it. */
export function openedList(layout: Layout, want: number, total: number): { layout: Layout; taken: Taken } {
  const px = (id: string) => widthOf(layout, id, total)
  const width = roomFor(want, px('list'), px('main'))
  let next = withWidth(layout, 'list', width ?? COLUMN_MIN, total)
  const taken: Taken = {}
  if (width !== undefined) return { layout: next, taken }
  let short = COLUMN_MIN + MAIN_MIN - px('list') - px('main')
  const right = Object.keys(layout).filter(id => id !== 'list' && id !== 'main')
  for (const id of right.sort((a, b) => px(b) - px(a))) {
    const give = Math.min(short, px(id) - COLUMN_MIN)
    if (give <= 0) continue
    next = withWidth(next, id, px(id) - give, total)
    taken[id] = give
    short -= give
  }
  return { layout: next, taken }
}

/** `layout` with what was taken given back, to the columns still open and as far as the workspace
 * has it. */
export function givenBack(layout: Layout, taken: Taken, total: number): Layout {
  let next = layout
  for (const [id, px] of Object.entries(taken)) {
    const give = Math.min(px, widthOf(next, 'main', total) - MAIN_MIN)
    if (layout[id] && give > 0) next = withWidth(next, id, widthOf(next, id, total) + give, total)
  }
  return next
}

/** How wide the sessions are in a new layout, and what to keep of it: only what the user did to them.
 * Dragging another column is the user's doing as well, and leaves them as wide as they `were`; a
 * narrow window folds them too. */
export function listNoted(layout: Layout, were: number, total: number, byUser: boolean) {
  const px = Math.round(widthOf(layout, 'list', total))
  if (!byUser || Math.abs(px - were) <= 1) return { px }
  return { px, keep: { shut: px === 0, width: px || undefined } }
}

/** A layout kept while the agents were a right column: the workspace has their place. */
export const withoutAgents = ({ agents = 0, main = 0, ...rest }: Layout): Layout => ({
  ...rest,
  main: main + agents,
})
