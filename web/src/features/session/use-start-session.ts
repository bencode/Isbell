// Starting something in a project: one of its machine's start templates, or a plain shell, in the
// project's directory. The new-session menu and ⌘K keep track of it here; the phone's page does so itself.

import { useState } from 'react'
import { errorText, useI18n } from '../../core/i18n'
import { useSpace, useSpaceView } from '../../core/space'
import { useTemplates } from '../../core/start-templates'
import { launchAgent, openShell, startAgent } from '../../model/herdr'
import type { Project } from '../../model/projects'
import { machineOf, type Space } from '../../model/space'
import { newArgs, promptArgs, type StartTemplate, startCall, usable } from '../../model/start-templates'

/** The shell's key among the choices: no template has an empty name. */
export const SHELL = ''

/** What to start: a template, with `say` the first thing it is told, or a plain shell. */
export type Choice = { template: StartTemplate; say?: string } | 'shell'

/** Starts `choice` in the project's directory; the pane it runs in, and whether that is a shell: one
 * asked for, or one whose command herdr did not see an agent come up from. */
export async function startIn(
  space: Space,
  { mid, path }: Project,
  choice: Choice,
): Promise<{ paneId: string; shell: boolean }> {
  if (choice === 'shell') {
    const paneId = await openShell(space.openThenEnd, mid, path)
    await space.refreshShells(mid)
    return { paneId, shell: true }
  }
  // Each agent takes its first prompt at the end, as its CLI expects (agy with `-i`).
  const args = [
    ...newArgs(choice.template.agent),
    ...(choice.say ? promptArgs(choice.template.agent, choice.say) : []),
  ]
  const call = startCall(choice.template, path, args)
  if (call.method === 'isbell.agent.start')
    return { paneId: (await startAgent(space.call, mid, call.p)).paneId, shell: false }
  const { paneId, recognized } = await launchAgent(space.call, mid, call.p)
  return { paneId, shell: !recognized }
}

/** Whether something can be started in it. */
export const startable = (project: Project) => project.online && !!project.path

type Handlers = {
  /** Where to go once the pane is running; `shell`, it runs a shell rather than an agent. */
  onStarted: (project: Project, paneId: string, shell: boolean, choice: Choice) => void
  /** What shows the choices, closed meanwhile, opens again to say why. */
  onFailed: (project: Project) => void
}

/** Starts one thing at a time in `project`, whether or not what shows the choices is still open.
 * `on`: it is open, and reads the machine's templates. */
export function useStartSession(
  project: Project | undefined,
  on: boolean,
  { onStarted, onFailed }: Handlers,
) {
  const t = useI18n()
  const space = useSpace()
  const caps = machineOf(useSpaceView().machines, project?.mid ?? '')?.state.caps
  // Those of agents herdr knows there; one this machine's gateway cannot start is not `able`.
  const templates = useTemplates(project?.mid, on)
    .filter(tm => caps?.agentKinds.includes(tm.agent))
    .map(template => ({ template, able: !!caps && usable(template, caps) }))
  /** What is starting, in which project: the template's name, or SHELL. */
  const [starting, setStarting] = useState<{ project: string; name: string }>()
  const [error, setError] = useState<string>()

  const start = async (choice: Choice) => {
    if (!project || starting) return
    setStarting({ project: project.key, name: choice === 'shell' ? SHELL : choice.template.name })
    setError(undefined)
    try {
      const { paneId, shell } = await startIn(space, project, choice)
      onStarted(project, paneId, shell, choice)
    } catch (err) {
      setError(errorText(t, err))
      onFailed(project)
    } finally {
      setStarting(undefined)
    }
  }
  const here = starting?.project === project?.key ? starting?.name : undefined
  return { templates, starting: here, error, start }
}
