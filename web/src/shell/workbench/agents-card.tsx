// The card a machine's agents are listed on: each team a run of rows, a faint line between one team
// and the next, from their names on, and none within a team.

import type { ReactNode } from 'react'

export function AgentsCard({ teams }: { teams: { key: string; node: ReactNode }[] }) {
  return (
    <div className="flex flex-none flex-col overflow-hidden rounded-[10px] border border-card-line bg-raised">
      {teams.map(({ key, node }, i) => (
        <div key={key} className="relative flex flex-col">
          {node}
          {i ? (
            <span
              aria-hidden
              className="pointer-events-none absolute top-0 right-0 left-11 border-t border-hair"
            />
          ) : null}
        </div>
      ))}
    </div>
  )
}
