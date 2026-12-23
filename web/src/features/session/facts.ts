// What a session's info says about its pane and how it is reached, in the current language.

import type { InfoGroup } from '../../components/info-panel'
import { errorText, type T } from '../../core/i18n'
import { agentKindName } from '../../model/agent-name'
import type { ConnStatus } from '../../model/connection'
import type { LinkStats } from '../../model/direct'
import type { Endpoint } from '../../model/path'
import type { Pane, Project } from '../../model/projects'
import type { DirectStatus, Via } from '../../model/space'
import { shellArg } from '../../utils/shell'
import { since } from '../../utils/time'

/** How to reach a pane by hand: an agent by its name in herdr, a shell or an agent without one by its
 * pane. It takes the pane over, since herdr lets one client hold it and the page showing this may. */
export const attachCommand = (project: Project, pane: Pane) =>
  `isbell terminal attach --control --takeover ${shellArg(
    `${project.machine}/${'session' in pane ? (pane.session.herdrName ?? pane.session.paneId) : pane.shell.paneId}`,
  )}`

type Fact = InfoGroup['rows'][number]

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

export type Connection = {
  via: Via
  relay: { url: string; status: ConnStatus }
  /** On a direct path: the pair it uses, once read. */
  stats?: LinkStats | undefined
  /** On the relay: where the machine's direct link stands, when the page tries one. */
  direct?: DirectStatus | undefined
}

/** The path a pane's page reaches it by: the direct link's pair, or the relay and why not direct. */
export function connectionFacts(t: T, c: Connection): InfoGroup {
  const path = { label: t('conn.path'), value: t(`via.${c.via}`) }
  const { stats, direct } = c
  const rows =
    c.via === 'relay'
      ? [
          path,
          { label: t('conn.relay'), value: `${new URL(c.relay.url).host} · ${t(`conn.${c.relay.status}`)}` },
          ...(direct ? [{ label: t('conn.direct'), value: directText(t, direct) }] : []),
        ]
      : [
          path,
          { label: t('conn.rtt'), value: stats?.rttMs === undefined ? '—' : `${stats.rttMs} ms` },
          endFact(t('conn.machineEnd'), t, stats?.remote),
          endFact(t('conn.browserEnd'), t, stats?.local, t('conn.end.hidden')),
          { label: t('conn.protocol'), value: stats ? stats.protocol.toUpperCase() : '—' },
        ]
  return { title: t('info.connection'), rows }
}

/** An end of the pair: its address in the code face, or `hidden` where there is none (an mDNS name
 * only stands in for one), then what kind of address that is. */
const endFact = (label: string, t: T, end: Endpoint | undefined, hidden?: string): Fact => {
  if (!end) return { label, value: '—' }
  const key = `conn.end.${end.type}`
  const kind = t.has(key) ? t(key) : end.type
  if (end.address && !end.address.endsWith('.local'))
    return { label, value: end.address, mono: true, note: kind }
  return hidden ? { label, value: hidden, note: kind } : { label, value: kind }
}

const directText = (t: T, direct: DirectStatus) =>
  direct.state === 'failed'
    ? t('conn.direct.failed', {
        reason: errorText(t, direct.error),
        min: Math.max(1, Math.ceil(direct.retryInMs / 60_000)),
      })
    : t(`conn.direct.${direct.state}`)
