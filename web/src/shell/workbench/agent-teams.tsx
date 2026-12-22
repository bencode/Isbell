// Teams of agents, one under another: each a run of rows, a line between one team and the next, from
// their names on, and none within a team.

import type { ReactNode } from 'react'

export function AgentTeams({ teams }: { teams: { key: string; node: ReactNode }[] }) {
  return teams.map(({ key, node }, i) => (
    <div key={key} className="relative flex flex-none flex-col">
      {node}
      {i ? (
        <span
          aria-hidden
          className="pointer-events-none absolute top-0 right-0 left-12 border-t border-line"
        />
      ) : null}
    </div>
  ))
}
