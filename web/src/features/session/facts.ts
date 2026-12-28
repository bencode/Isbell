// What a session's info says about its pane, in the current language.

import type { InfoGroup } from '../../components/info-panel'
import type { T } from '../../core/i18n'
import { agentKindName } from '../../model/agent-name'
import type { Pane, Project } from '../../model/projects'
import { shellArg } from '../../utils/shell'
import { since } from '../../utils/time'

/** How to reach a pane by hand: an agent by its name in herdr, a shell or an agent without one by its
 * pane. It takes the pane over, since herdr lets one client hold it and the page showing this may. */
export const attachCommand = (project: Project, pane: Pane) =>
  `isbell terminal attach --control --takeover ${shellArg(
    `${project.machine}/${'session' in pane ? (pane.session.herdrName ?? pane.session.paneId) : pane.shell.paneId}`,
  )}`

/** The session, or the plain terminal, then the machine it runs on. */
export function paneFacts(
  t: T,
  now: number,
  project: Project,
  pane: Pane,
  branch?: string | null,
): InfoGroup[] {
  const own: InfoGroup =
    'session' in pane
      ? {
          title: t('info.session'),
          rows: [
            ...(pane.session.role ? [{ label: t('facts.role'), value: pane.session.role }] : []),
            { label: t('facts.agent'), value: agentKindName(pane.session.kind) ?? '—' },
            {
              label: t('facts.status'),
              value: t('facts.statusFor', {
                status: t(`status.${pane.session.status}`),
                since: since(pane.session.statusSince, now, t.locale),
              }),
            },
            ...(branch ? [{ label: t('facts.branch'), value: branch, mono: true }] : []),
            { label: t('facts.pane'), value: pane.session.paneId, mono: true },
          ],
        }
      : {
          title: t('info.terminal'),
          rows: [
            { label: t('facts.title'), value: pane.shell.title ?? '—' },
            ...(branch ? [{ label: t('facts.branch'), value: branch, mono: true }] : []),
            { label: t('facts.pane'), value: pane.shell.paneId, mono: true },
          ],
        }
  return [
    own,
    {
      title: t('info.machine'),
      rows: [
        { label: t('facts.name'), value: project.machine },
        { label: t('facts.status'), value: project.online ? t('facts.online') : t('facts.offline') },
        { label: t('facts.dir'), value: project.display, mono: true },
      ],
    },
  ]
}
