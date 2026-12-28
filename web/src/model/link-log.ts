// The connection's timeline, as the iPhone app keeps it (IsbellKit's LinkLog.swift): when the page came
// to the front, what became of the relay socket, and how long each step took. It is copied out of the
// page and handed to others, so a line holds times, counts and error codes only: never a key, an
// address, a machine's name, a path or what was said. In memory alone: a page loaded anew starts over.

/** Adds a line to a timeline. */
export type LinkNote = (line: string) => void

/** Over an hour of a relay that cannot be reached, at two lines a dial. */
const KEPT = 300

const lines: string[] = []

export const linkNote: LinkNote = line => {
  lines.push(`${new Date().toISOString()} ${line}`)
  if (lines.length > KEPT) lines.shift()
}

/** The timeline, oldest first, under the web app's `version`. */
export const linkLog = (version: string) => [`Isbell web ${version}`, ...lines].join('\n')
