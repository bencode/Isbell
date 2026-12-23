// The marks Claude Code wraps around text pasted into a prompt, each on a line of its own, in its
// transcript and in what it tells its hooks.

const OPENED = '<pasted_content id="'
const CLOSED = '</pasted_content id="'
// With the line break inside each, which is the mark's own; a space where the hook made one line of it.
const PASTE_MARK = /<pasted_content id="[^"]*">\s?|\s?<\/pasted_content id="[^"]*">/g

/** A prompt as it was given, its own lines and blanks as they were. */
export const unwrapPastes = (prompt: string) => prompt.replace(PASTE_MARK, '')

/** The start of a prompt that the hook kept as one line, without the marks: cut there, the closing
 * one may be short. */
export function withoutPasteMarks(line: string): string {
  if (!line.includes(OPENED)) return line
  const clean = unwrapPastes(line)
  const at = clean.lastIndexOf('<')
  const tail = clean.slice(at)
  const cut = at >= 0 && (CLOSED.startsWith(tail) || (tail.startsWith(CLOSED) && !tail.includes('>')))
  return (cut ? clean.slice(0, at) : clean).trim()
}
