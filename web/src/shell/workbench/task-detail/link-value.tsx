// A link a goal or a task gives: a file under one of the machine's projects opens in a tab; anything
// else reads as it is.

import { Link } from 'react-router'
import { useProjects } from '../../../core/space'
import { useTabActions } from '../../../core/tabs'
import { projectHolding } from '../../../model/files/worktrees'
import { fileTabId } from '../tab-kinds'

const LINK = 'text-accent no-underline hover:underline'

export function LinkValue({ mid, value, label }: { mid: string; value: string; label?: string }) {
  const { href } = useTabActions()
  const projects = useProjects()
  const abs = value.replace(/^file:/, '')
  const found = value.startsWith('file:') ? projectHolding(projects, mid, abs) : undefined
  return found ? (
    <Link to={href(fileTabId(found.project.key, found.rel))} className={LINK}>
      {label ?? abs}
    </Link>
  ) : (
    (label ?? value)
  )
}
