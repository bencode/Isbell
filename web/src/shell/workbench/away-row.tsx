// A role no agent runs, in the right column: an empty ring where a face would be, its name and the task it follows, and,
// leading a team, the team's fold. Opening it opens the session that took it last, in the project it
// ran in, where it can be resumed; one with no such session here does not open.

import { Link } from 'react-router'
import { useI18n } from '../../core/i18n'
import { useProjects } from '../../core/space'
import { projectHolding } from '../../model/files/worktrees'
import type { Doing } from '../../model/goals'
import type { Away } from '../../model/roles'
import { closedTabId, withTab } from '../../model/tabs'
import { projectHref } from '../../utils/hrefs'
import { OPEN, TaskText, type Team, TeamToggle } from './agent-row'

type Props = { away: Away; doing?: Doing | undefined; team?: Team | undefined }

export function AwayRow({ away: { machine, role, last }, doing, team }: Props) {
  const t = useI18n()
  const projects = useProjects()
  const at = last && projectHolding(projects, machine, last.dir)
  const body = (
    <>
      <span className="min-w-0 truncate font-medium text-faint">{role.name}</span>
      <span className="min-w-0 flex-1 truncate text-[12.5px] text-muted">
        {doing ? <TaskText doing={doing} /> : null}
      </span>
    </>
  )
  const look = 'flex flex-1 items-baseline gap-1.5'
  return (
    <div className="relative flex flex-none items-center gap-2 rounded-[7px] px-2 py-[5px] transition-colors duration-75 hover:bg-hover">
      {/* In a face's place, the mark the Away filter has. */}
      <span aria-hidden className="grid size-[22px] flex-none place-items-center">
        <span className="size-2 rounded-full shadow-[inset_0_0_0_1.5px_var(--faint)]" />
      </span>
      {last && at ? (
        <Link
          to={{
            pathname: projectHref(at.project.key),
            search: withTab('', closedTabId(machine, last.agent, last.id)),
          }}
          title={t('active.away')}
          className={`${OPEN} ${look} no-underline`}
        >
          {body}
        </Link>
      ) : (
        <span title={t('active.awayNoRecord')} className={`min-w-0 text-[13px] leading-5 ${look}`}>
          {body}
        </span>
      )}
      {team ? <TeamToggle team={team} /> : null}
    </div>
  )
}
