// What an agent's tab is called: its title, which the user gives its pane or its agent gives its
// terminal (the task); without one, how herdr knows it: its herdr name, else its kind and its pane,
// as a stand-in rather than a name. Its role (`isbell role`) is who it is, shown apart.

const PANE = /^w([^:]+):p(\d+)$/

/** A pane id as short as it reads: 'w1A:p1' → '1A', 'w1A:p2' → '1A:2'; anything else as it is. */
export function shortPane(paneId: string) {
  const match = PANE.exec(paneId)
  if (!match) return paneId
  const [, workspace = '', pane] = match
  return pane === '1' ? workspace : `${workspace}:${pane}`
}

/** What an agent's tab is called: its title, else its herdr name, else its kind and short pane. */
export const shownName = (
  title: string | undefined,
  herdrName: string | undefined,
  kind: string | undefined,
  paneId: string,
) => title ?? herdrName ?? `${kind ?? 'agent'} · ${shortPane(paneId)}`

/** Whether it goes by its kind and pane: no title, no herdr name. */
export const isFallback = (s: { title?: string | undefined; herdrName?: string | undefined }) =>
  !s.title && !s.herdrName
