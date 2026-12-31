// How wide the frame's columns are, as shares of its width the split library keeps. Only the workspace
// gives way to a column that opens, so what stands beside it keeps its width.

import type { Layout, PanelSize } from 'react-resizable-panels'

/** Narrow as the workspace goes, and as a column anyone may want. */
export const MAIN_MIN = 200
export const COLUMN_MIN = 100

/** `layout` with a column `px` wide; `main` is what the workspace measures now. */
export function withWidth(layout: Layout, id: string, px: number, main: PanelSize): Layout {
  const share = (px * main.asPercentage) / main.inPixels
  return { ...layout, [id]: share, main: (layout.main ?? 0) - (share - (layout[id] ?? 0)) }
}

/** How wide a column wanted at `want` opens, out of what it and the workspace have; nothing where that
 * is too little for it. */
export function roomFor(want: number, now: number, main: number): number | undefined {
  const width = Math.min(want, now + main - MAIN_MIN)
  return width < COLUMN_MIN ? undefined : width
}

/** A layout kept while the agents were a right column: the workspace has their place. */
export const withoutAgents = ({ agents = 0, main = 0, ...rest }: Layout): Layout => ({
  ...rest,
  main: main + agents,
})
