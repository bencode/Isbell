// Project-scoped Skills list in Column 2 (`ListColumn`): shows `<project>/.agents/skills` first
// (highlighting project skills that override a same-named global skill) followed by that machine's
// `~/.agents/skills`. Single-click opens/reuses the unpinned skill preview tab; double-click pins.

import { Folder, Pin, RotateCw, Search, X } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { Button } from '../../components/button'
import { errorText, useI18n } from '../../core/i18n'
import { useMachineSkills } from '../../core/skills'
import { useProjects, useSpaceView } from '../../core/space'
import { useTabActions, useTabRoute } from '../../core/tabs'
import { filterSkills, type SkillEntry, skillsForProject } from '../../model/skills'
import { machineOf } from '../../model/space'
import { useKeptScroll } from '../../utils/kept-scroll'
import { skillTabId } from './tab-kinds'

export function SkillsPanel({ projectKey }: { projectKey: string }) {
  const t = useI18n()
  const project = useProjects().find(p => p.key === projectKey)
  const { machines } = useSpaceView()
  const machine = project ? machineOf(machines, project.mid) : undefined
  const { skills, status, error, refresh } = useMachineSkills(project?.mid, project ? [project.path] : [])
  const { open, shown } = useTabRoute()
  const { href, keep } = useTabActions()
  const [query, setQuery] = useState('')
  const scroll = useKeptScroll<HTMLDivElement>()

  if (!project) return <p className="m-3.5 text-xs text-muted">{t('project.gone')}</p>
  if (!machine?.online) return <p className="m-3.5 text-xs text-muted">{t('skills.offline')}</p>
  if (status === 'unsupported') return <p className="m-3.5 text-xs text-muted">{t('skills.old')}</p>

  const pinnedIds = new Set(open.filter(tab => tab.pinned).map(tab => tab.id))
  const scoped = skillsForProject(skills, project.path)
  const filtered = filterSkills(scoped, query)
  const projectSkills = filtered.filter(s => s.scope === 'project')
  const globalSkills = filtered.filter(s => s.scope === 'global')

  const renderGroup = (heading: string, items: readonly SkillEntry[]) => {
    if (!items.length) return null
    return (
      <section className="flex flex-col gap-0.5 pb-2">
        <div className="flex items-center gap-1.5 px-2 pt-1.5 pb-1 text-[11px] font-semibold text-faint">
          <span className="min-w-0 truncate">{heading}</span>
          <span className="flex-none font-mono font-normal">{items.length}</span>
        </div>
        {items.map(skill => {
          const tabId = skillTabId(project.mid, skill.dir)
          const active = shown === tabId
          const pinned = pinnedIds.has(tabId)
          return (
            <Link
              key={`${skill.scope}:${skill.dir}`}
              to={href(tabId)}
              aria-current={active ? 'page' : undefined}
              onDoubleClick={() => keep(tabId)}
              title={skill.dir}
              className={`flex flex-col gap-0.5 rounded-md px-2 py-1.5 text-left text-text no-underline transition-colors duration-75 hover:bg-hover active:bg-press focus-visible:outline-2 focus-visible:outline-accent ${active ? 'bg-selected' : ''}`}
            >
              <div className="flex min-w-0 items-center gap-1.5">
                <span className="min-w-0 flex-1 truncate font-mono text-[12.5px] font-semibold text-text">
                  {skill.name}
                </span>
                {skill.version ? (
                  <span className="flex-none font-mono text-[10.5px] text-faint">v{skill.version}</span>
                ) : null}
                {skill.scope === 'project' && skill.overridesGlobal ? (
                  <span className="flex-none rounded bg-accent-soft px-1 text-[10px] leading-4 font-semibold text-accent">
                    {t('skills.overrides')}
                  </span>
                ) : null}
                {skill.hasSubfiles ? <Folder size={12} className="flex-none text-faint" aria-hidden /> : null}
                {pinned ? <Pin size={12} className="flex-none text-faint" aria-hidden /> : null}
              </div>
              {skill.description ? (
                <p className="m-0 line-clamp-2 text-[11.5px] leading-4 text-muted">{skill.description}</p>
              ) : null}
            </Link>
          )
        })}
      </section>
    )
  }

  return (
    <aside className="flex min-h-0 min-w-0 flex-1 flex-col bg-side">
      <div className="flex min-w-0 flex-none items-center gap-1.5 border-b border-line p-2.5">
        <div className="relative flex min-w-0 flex-1 items-center">
          <Search size={13} className="pointer-events-none absolute left-2 text-faint" />
          <input
            type="text"
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder={t('skills.search')}
            className="h-7 w-full rounded-md border border-line bg-bg pr-6 pl-7 text-xs text-text outline-none placeholder:text-faint focus:border-accent"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label={t('sessions.clear')}
              className="absolute right-1.5 grid size-4 cursor-pointer place-items-center rounded border-0 bg-transparent p-0 text-faint hover:text-text"
            >
              <X size={12} />
            </button>
          ) : null}
        </div>
        <Button
          size="icon"
          variant="quiet"
          onClick={refresh}
          aria-label={t('skills.refresh')}
          title={t('skills.refresh')}
        >
          <RotateCw size={14} className={status === 'loading' ? 'animate-spin' : undefined} />
        </Button>
      </div>
      <div {...scroll} className="min-h-0 flex-1 overflow-auto px-1.5 py-1.5">
        {status === 'error' && scoped.length ? (
          <p className="m-0 px-2 pb-1.5 text-xs text-danger">{errorText(t, error)}</p>
        ) : null}
        {status === 'loading' && !scoped.length ? (
          <p className="m-2 text-xs text-faint">{t('skills.loading')}</p>
        ) : status === 'error' && !scoped.length ? (
          <p className="m-2 text-xs text-danger">{errorText(t, error)}</p>
        ) : !scoped.length ? (
          <p className="m-2 text-xs text-muted">{t('skills.none')}</p>
        ) : !filtered.length ? (
          <p className="m-2 text-xs text-muted">{t('skills.noMatch')}</p>
        ) : (
          <>
            {renderGroup(`${t('skills.project')} · ${project.name}`, projectSkills)}
            {renderGroup(`${project.machine} · ~/.agents/skills`, globalSkills)}
          </>
        )}
      </div>
    </aside>
  )
}
