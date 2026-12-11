// What a skill tab shows: `SKILL.md` (or a selected subfile in `?file=…`) via the existing
// `<Preview shareable={false} />`, paired with a collapsible `<DirTree />` whenever the skill
// directory contains subfiles or subdirectories.

import { PanelLeftClose, PanelLeftOpen } from 'lucide-react'
import { useCallback, useMemo, useState } from 'react'
import { type Params, useLocation } from 'react-router'
import { IconButton, SMALL_ICON } from '../../components/icon-button'
import { useI18n } from '../../core/i18n'
import { useListing } from '../../core/remote-files'
import { useSpaceView } from '../../core/space'
import { useTabActions, useTabQuery } from '../../core/tabs'
import { DirTree } from '../../features/files/dir-tree'
import { ScrollScope } from '../../features/files/file-page'
import { Preview } from '../../features/files/preview'
import { isAbsPath, nameOf, resolveLink } from '../../model/files/paths'
import type { FilesRoot } from '../../model/files/worktrees'
import { homeOf, tildify } from '../../model/projects'
import { machineOf } from '../../model/space'
import { withTab } from '../../model/tabs'

export function SkillTabPane({ id, params: { mid = '', '*': rest = '' } }: { id: string; params: Params }) {
  const t = useI18n()
  const { machines } = useSpaceView()
  const dir = rest ? (isAbsPath(rest) ? rest : `/${rest}`) : ''
  const online = machineOf(machines, mid)?.online ?? false

  if (!online) return <p className="m-6 text-muted">{t('skills.offline')}</p>
  if (!dir) return null
  return <SkillTabBody id={id} mid={mid} dir={dir} />
}

function SkillTabBody({ id, mid, dir }: { id: string; mid: string; dir: string }) {
  const t = useI18n()
  const { pathname } = useLocation()
  const { setQuery } = useTabActions()
  const tabQuery = useTabQuery(id)
  const [treeOpen, setTreeOpen] = useState(true)

  const rawFile = new URLSearchParams(tabQuery).get('file')
  const resolved = rawFile ? resolveLink('SKILL.md', rawFile) : undefined
  const rel = resolved?.kind === 'file' ? resolved.rel : 'SKILL.md'

  const rootListing = useListing(mid, dir)
  const hasSubfiles = useMemo(() => {
    if (rel !== 'SKILL.md') return true
    return (rootListing.data?.entries ?? []).some(
      entry =>
        !entry.name.startsWith('.') &&
        (entry.kind === 'dir' || (entry.name !== 'SKILL.md' && entry.name !== 'VERSION')),
    )
  }, [rootListing.data, rel])

  const skillRoot = useMemo<FilesRoot>(() => {
    const home = homeOf([dir])
    return {
      key: `skill:${mid}:${dir}`,
      path: dir,
      display: home ? tildify(dir, home) : dir,
      branch: null,
      own: true,
    }
  }, [mid, dir])

  const selectRel = useCallback(
    (nextRel: string) => {
      const next = nextRel === 'SKILL.md' ? '' : new URLSearchParams({ file: nextRel }).toString()
      setQuery(id, next)
    },
    [id, setQuery],
  )

  const hrefForRel = useCallback(
    (targetRel: string) => {
      const next = targetRel === 'SKILL.md' ? '' : new URLSearchParams({ file: targetRel }).toString()
      return `${pathname}${withTab(next, id)}`
    },
    [pathname, id],
  )

  return (
    <div className="flex h-full min-w-0">
      {hasSubfiles ? (
        treeOpen ? (
          <aside className="flex w-[min(200px,38%)] flex-none flex-col border-r border-line bg-side">
            <header className="flex h-[34px] flex-none items-center gap-1 border-b border-line pr-1.5 pl-2.5 text-xs">
              <span
                className="min-w-0 flex-1 truncate font-mono text-[11.5px] font-semibold text-muted"
                title={skillRoot.display}
              >
                {nameOf(dir)}
              </span>
              <IconButton label={t('skills.foldTree')} size="small" onClick={() => setTreeOpen(false)}>
                <PanelLeftClose {...SMALL_ICON} />
              </IconButton>
            </header>
            <div className="min-h-0 flex-1 overflow-auto px-1 py-1.5">
              <DirTree
                mid={mid}
                root={dir}
                current={rel}
                onSelect={selectRel}
                pinFirst="SKILL.md"
                rootListing={rootListing}
              />
            </div>
          </aside>
        ) : (
          <div className="flex w-[34px] flex-none flex-col items-center border-r border-line bg-side">
            <div className="flex h-[34px] w-full items-center justify-center border-b border-line">
              <IconButton label={t('skills.unfoldTree')} size="small" onClick={() => setTreeOpen(true)}>
                <PanelLeftOpen {...SMALL_ICON} />
              </IconButton>
            </div>
          </div>
        )
      ) : null}
      <ScrollScope value={`tab:${id}:${rel}`}>
        <div className="flex min-w-0 flex-1">
          <Preview mid={mid} root={skillRoot} rel={rel} hrefOf={hrefForRel} shareable={false} />
        </div>
      </ScrollScope>
    </div>
  )
}
