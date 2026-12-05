// The lines a path is written with, as an agent writes them after it (`a.ts:42`, `a.ts#L3-L9`), and
// as an address carries them to the file (`?line=3-9`).

/** Counted from 1, `from` <= `to`. */
export type Lines = { from: number; to: number }

/** A line, or a range of lines, after a path: `:12`, `:12:3`, or as GitHub writes it, `#L12-L20`;
 * its first line and its last, a column, if any, left out. */
export const LINE = /(?::(\d+)(?::\d+)?|#L(\d+)(?:C\d+)?(?:-L?(\d+)(?:C\d+)?)?)$/

/** The lines written at the end of `text`, if any. */
export function linesAfter(text: string): Lines | undefined {
  const [, colon, hash, end] = LINE.exec(text) ?? []
  const from = Number(colon ?? hash)
  return range(from, end === undefined ? from : Number(end))
}

/** The lines as an address writes them: `42`, or `3-9`. */
export const lineParam = ({ from, to }: Lines) => (from === to ? `${from}` : `${from}-${to}`)

/** The lines an address's `line` names, if it names any. */
export function linesFrom(param: string | null): Lines | undefined {
  const [, from, to] = /^(\d+)(?:-(\d+))?$/.exec(param ?? '') ?? []
  return from === undefined ? undefined : range(Number(from), Number(to ?? from))
}

function range(a: number, b: number): Lines | undefined {
  if (!(a > 0 && b > 0)) return undefined
  return { from: Math.min(a, b), to: Math.max(a, b) }
}
