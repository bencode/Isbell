// Clicks and the wheel, for the program in a pane. herdr streams only the screen, and not the modes a
// program asks for, so xterm never reports the mouse. What is sent is only where, in cells; herdr
// knows whether the program wants it, and how it reads it, and otherwise drops a click or scrolls
// its own history.

/** A cell, counted from 0 as herdr counts it. */
export type Position = { column: number; row: number }

export type Pointer =
  | ({ type: 'mouse'; action: 'down' | 'up'; modifiers: number } & Position)
  | ({ type: 'scroll'; direction: 'up' | 'down'; lines: number; modifiers: number } & Position)

/** `left`: what was turned short of a notch. A trackpad sends many small deltas that only add up
 * to a line together. `cell`: a row's height in pixels. Below zero, notches turn up. */
export function turnWheel(
  left: number,
  event: Pick<WheelEvent, 'deltaY' | 'deltaMode'>,
  cell: number,
  rows: number,
): { notches: number; left: number } {
  const total = left + event.deltaY * ([1, cell, cell * rows][event.deltaMode] ?? 1)
  const notches = Math.trunc(total / cell)
  return { notches, left: total - notches * cell }
}

/** The cell under a point in a terminal of the given box and size. */
export function cellAt(
  point: { x: number; y: number },
  box: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>,
  size: { cols: number; rows: number },
): Position {
  const at = (offset: number, span: number, cells: number) =>
    Math.min(cells - 1, Math.max(0, Math.floor((offset / span) * cells)))
  return {
    column: at(point.x - box.left, box.width, size.cols),
    row: at(point.y - box.top, box.height, size.rows),
  }
}

/** A press let go in the cell it began in, with nothing selected and no link asked for; a drag
 * selects, and a link opens, here. */
export const isClick = (down: Position, up: Position, selected: boolean, linkKey: boolean): boolean =>
  !selected && !linkKey && down.column === up.column && down.row === up.row

/** The keys held, as herdr reads them: Shift 1, Ctrl 2, Alt 4. */
export const modifiersOf = (e: { shiftKey: boolean; ctrlKey: boolean; altKey: boolean }): number =>
  (e.shiftKey ? 1 : 0) | (e.ctrlKey ? 2 : 0) | (e.altKey ? 4 : 0)
