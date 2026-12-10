// What an agent is called on the page. Its name is its role (`isbell role`), which the agent takes
// itself, asked from the page or not; without one, the task its terminal names; without that, how
// herdr knows it: its herdr name, else its kind and its pane, as a stand-in rather than a name.

const PANE = /^w([^:]+):p(\d+)$/

/** A pane id as short as it reads: 'w1A:p1' → '1A', 'w1A:p2' → '1A:2'; anything else as it is. */
export function shortPane(paneId: string) {
  const match = PANE.exec(paneId)
  if (!match) return paneId
  const [, workspace = '', pane] = match
  return pane === '1' ? workspace : `${workspace}:${pane}`
}

/** How herdr knows an agent, for one with neither a role nor a task: its herdr name, else its kind
 * and short pane. */
export const fallbackName = (herdrName: string | undefined, kind: string | undefined, paneId: string) =>
  herdrName ?? `${kind ?? 'agent'} · ${shortPane(paneId)}`

/** What an agent is called on the page: its role, else its task, else its fallback. */
export const shownName = (
  role: string | undefined,
  title: string | undefined,
  herdrName: string | undefined,
  kind: string | undefined,
  paneId: string,
) => role ?? title ?? fallbackName(herdrName, kind, paneId)

type Called = {
  role?: { name: string } | undefined
  title?: string | undefined
  herdrName?: string | undefined
}

/** Whether it goes by its kind and pane: no role, no task, no herdr name. */
export const isFallback = (s: Called) => !s.role && !s.title && !s.herdrName

/** What goes under or beside its name: its task, where its role is the name. */
export const subOf = (s: Called) => (s.role ? s.title : undefined)
