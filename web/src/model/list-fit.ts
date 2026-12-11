// How the right column's agents fit its height, as Jun's Agents list does (internal/app/agents_fit.go):
// in rows of two lines if they all fit, else in rows of one line, else in rows of one line with those
// standing by folded into one line. The heights and gaps are the column's own.

/** Heights, in pixels. */
export const ROW_TWO = 44
export const ROW_ONE = 28
export const HEADING = 24
/** Between the rows of a team, between the teams and the heading of a machine, between machines. */
export const ROW_GAP = 2
export const BLOCK_GAP = 4
export const MACHINE_GAP = 12

/** What a machine lists: whether under its name, and how many rows each of its teams shows. */
export type MachineShape = { heading: boolean; blocks: number[] }

export type Fit = { compact: boolean; foldIdle: boolean }

/** The height the machines take in rows of `row` pixels. */
export function listHeight(machines: MachineShape[], row: number): number {
  const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)
  const gaps = (n: number, gap: number) => Math.max(0, n - 1) * gap
  const machine = ({ heading, blocks }: MachineShape) =>
    (heading ? HEADING : 0) +
    sum(blocks.map(rows => rows * row + gaps(rows, ROW_GAP))) +
    gaps(blocks.length + (heading ? 1 : 0), BLOCK_GAP)
  return sum(machines.map(machine)) + gaps(machines.length, MACHINE_GAP)
}

/** How the machines fit in `height`; all fits while the height is not known yet. */
export function listFit(height: number | undefined, machines: MachineShape[]): Fit {
  if (height === undefined) return { compact: false, foldIdle: false }
  return {
    compact: listHeight(machines, ROW_TWO) > height,
    foldIdle: listHeight(machines, ROW_ONE) > height,
  }
}
