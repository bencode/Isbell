// The path a stream or a machine's calls take, and what a panel says of it. The direct link is read
// again every few seconds while that shows, since neither the space nor the browser announces changes
// to it.

import { useEffect, useState } from 'react'
import type { InfoGroup } from '../components/info-panel'
import type { ConnStatus } from '../model/connection'
import type { LinkStats } from '../model/direct'
import type { Endpoint } from '../model/path'
import type { DirectStatus, Via } from '../model/space'
import { errorText, type T } from './i18n'
import { useSpace } from './space'

const EVERY_MS = 2_000

type Link = { via?: Via; direct?: DirectStatus; stats?: LinkStats | undefined }

/**
 * Where machine `mid`'s direct link stands and, on a direct path, its pair; read while mounted.
 * `via` is the path a stream took, or `calls` for the path calls take, which changes as links come
 * and go.
 */
export function useLink(mid: string, via: Via | 'calls' | undefined): Link {
  const space = useSpace()
  const [link, setLink] = useState<Link>({})
  useEffect(() => {
    if (!via) return
    let live = true
    const read = async () => {
      const at = via === 'calls' ? space.callVia(mid) : via
      const direct = space.directStatus(mid)
      const stats = at !== 'relay' && direct.state === 'open' ? await direct.link.stats() : undefined
      if (live) setLink({ via: at, direct, stats })
    }
    // The next read waits for this one, so slow reads never pile up; once the effect is over, the
    // pending one finds `live` false and the chain stops. A failed read keeps the last on screen.
    const tick = async () => {
      if (!live) return
      await read().catch(err => console.warn('could not read the direct link', mid, err))
      if (live) setTimeout(tick, EVERY_MS)
    }
    void tick()
    return () => {
      live = false
    }
  }, [space, mid, via])
  return link
}

type Fact = InfoGroup['rows'][number]

type Connection = {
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
