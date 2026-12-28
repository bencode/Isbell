// Which of a project's worktrees its files are browsed in, on a phone: the branch, and a sheet to
// find another by branch or directory, listed afresh each time.

import { GitBranch } from 'lucide-react'
import { useI18n } from '../../../core/i18n'
import { useSpace } from '../../../core/space'
import { refreshWorktrees } from '../../../core/worktrees'
import { type FilesRoot, matchRoots } from '../../../model/files/worktrees'
import type { Project } from '../../../model/projects'
import { PickGroup, PickRow, PickSheet } from '../pick-sheet'

type Props = { project: Project; roots: FilesRoot[]; root: FilesRoot; onPick: (root: FilesRoot) => void }

export function WorktreeSheet({ project, roots, root, onPick }: Props) {
  const t = useI18n()
  const { call } = useSpace()
  const branchOf = (at: FilesRoot) => at.branch ?? t('files.detached')
  return (
    <PickSheet
      title={t('files.switchWorktree')}
      placeholder={t('files.findWorktree')}
      className=""
      count={query =>
        query
          ? `${matchRoots(roots, query).length} / ${roots.length}`
          : t('files.worktreeCount', { n: roots.length })
      }
      onOpen={() => void refreshWorktrees(call, project)}
      rows={(query, close) => {
        const found = matchRoots(roots, query)
        if (!found.length) return null
        return (
          <PickGroup>
            {found.map(at => (
              <PickRow
                key={at.key}
                name={branchOf(at)}
                path={at.display}
                query={query}
                tag={at.own ? t('files.here') : undefined}
                current={at.key === root.key}
                onPick={() => {
                  close()
                  if (at.key !== root.key) onPick(at)
                }}
              />
            ))}
          </PickGroup>
        )
      }}
    >
      <GitBranch size={15} className="flex-none text-muted max-[350px]:hidden" />
      <b className="min-w-0 truncate text-[15px] font-semibold">{branchOf(root)}</b>
    </PickSheet>
  )
}
