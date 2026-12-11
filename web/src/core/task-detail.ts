// A task's detail, read when the task is shown: from version 2 of goals.json on, it is in its own
// file (`~/.isbell/tasks/T<id>.json`), so the list stays small. A task of version 1 holds it itself.

import { useEffect, useState } from 'react'
import { isMissing, read } from '../model/files/remote'
import { inlineDetail, parseTaskDetail, type Task, type TaskDetail, taskDetailPath } from '../model/goals'
import { useSpace } from './space'

/** Far above what a task's detail takes. */
const DETAIL_MAX = 1 << 20

const EMPTY: TaskDetail = { activity: [], sessions: [] }

/** The detail of `task` on machine `mid`; empty until it is read, or when it cannot be. Read again
 * whenever the task changes in the book. */
export function useTaskDetail(mid: string, task: Task | undefined): TaskDetail {
  const space = useSpace()
  const [found, setFound] = useState<{ mid: string; task: Task; detail: TaskDetail }>()
  useEffect(() => {
    if (!task || task.detailed) return
    let live = true
    read(space.openStream, mid, taskDetailPath(task.id), DETAIL_MAX)
      .then(file => {
        const detail = file.bytes ? parseTaskDetail(new TextDecoder().decode(file.bytes)) : undefined
        if (!detail) console.warn('cannot read', taskDetailPath(task.id), 'of', mid)
        if (live) setFound({ mid, task, detail: detail ?? EMPTY })
      })
      .catch(err => {
        if (!isMissing(err)) console.warn('could not read', taskDetailPath(task.id), 'of', mid, err)
        if (live) setFound({ mid, task, detail: EMPTY })
      })
    return () => {
      live = false
    }
  }, [space, mid, task])
  if (!task) return EMPTY
  if (task.detailed) return inlineDetail(task)
  // The last read of the same task stands until the new one comes, rather than flash empty.
  return found?.mid === mid && found.task.id === task.id ? found.detail : EMPTY
}
