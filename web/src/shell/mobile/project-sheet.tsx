// Which project's files a phone shows: the project, and a sheet to pick another, by machine, those
// not listed but with agents in them after. Those of a machine offline cannot be read, so cannot be
// picked.

import { useI18n } from '../../core/i18n'
import { useProjects } from '../../core/space'
import { browsable, type Project } from '../../model/projects'
import { PickGroup, PickRow, PickSheet } from './pick-sheet'

type Props = { current: Project | undefined; onPick: (project: Project) => void }

export function ProjectSheet({ current, onPick }: Props) {
  const t = useI18n()
  const projects = browsable(useProjects()).sort((a, b) => Number(b.online) - Number(a.online))

  const rows = (query: string, close: () => void) => {
    const needle = query.toLowerCase()
    const found = projects.filter(p => [p.name, p.display].some(text => text.toLowerCase().includes(needle)))
    const row = (p: Project) => (
      <PickRow
        key={p.key}
        name={p.name}
        path={p.display}
        query={query}
        current={p.key === current?.key}
        disabled={!p.online}
        onPick={() => {
          close()
          if (p.key !== current?.key) onPick(p)
        }}
      />
    )
    return [...new Set(found.map(p => p.mid))].flatMap(mid => {
      const here = found.filter(p => p.mid === mid)
      const listed = here.filter(p => p.configured)
      const others = here.filter(p => !p.configured)
      const online = here[0]?.online
      const machine = (
        <>
          <span className={`size-[7px] flex-none rounded-full ${online ? 'bg-ok' : 'bg-line-strong'}`} />
          {here[0]?.machine}
          {online ? null : ` · ${t('side.offline')}`}
        </>
      )
      return [
        listed.length ? (
          <PickGroup key={mid} title={machine}>
            {listed.map(row)}
          </PickGroup>
        ) : null,
        others.length ? (
          <PickGroup
            key={`${mid}:others`}
            // Under its machine's group it needs no name; without one, the same path may be on several.
            title={
              listed.length ? (
                t('mobile.unlisted')
              ) : (
                <>
                  {machine} · {t('mobile.unlisted')}
                </>
              )
            }
          >
            {others.map(row)}
          </PickGroup>
        ) : null,
      ].filter(Boolean)
    })
  }

  return (
    <PickSheet
      title={t('mobile.switchProject')}
      placeholder={t('mobile.findProject')}
      className="max-w-[42%] flex-none max-[350px]:max-w-[38%]"
      rows={(query, close) => {
        const groups = rows(query, close)
        return groups.length ? groups : null
      }}
    >
      <b className="min-w-0 truncate text-[15px] font-semibold">{current?.name ?? t('mobile.pickProject')}</b>
    </PickSheet>
  )
}
