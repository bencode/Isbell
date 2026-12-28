// The connection of a page come back to, or online again: made sure of at once, rather than at its
// next try.

import type { ConnStatus } from '../model/connection'
import type { LinkNote } from '../model/link-log'
import type { Space } from '../model/space'
import { PHONE } from '../utils/phone'

/** A phone cuts the connection of a page left this long, often without the page being told. */
const KEPT_HIDDEN_MS = 10_000

const network = () => (navigator.onLine ? 'online' : 'offline')

/** Reconnects `space` whenever the page is back, then calls `woken`; returns how to stop. `log.note` is
 * told when the page comes back and when the network changes. */
export function reconnectOnReturn(
  space: Pick<Space, 'reconnectNow' | 'redial'>,
  woken?: () => void,
  log?: { note: LinkNote; relay: () => ConnStatus },
) {
  const visible = () => document.visibilityState === 'visible'
  let hiddenAt = visible() ? undefined : Date.now()
  const wake = () => {
    if (!visible()) {
      hiddenAt ??= Date.now()
      return
    }
    const hidden = hiddenAt === undefined ? 0 : Date.now() - hiddenAt
    if (hiddenAt !== undefined) {
      const behind = Math.floor(hidden / 1000)
      log?.note(`front: behind for ${behind} s, network ${network()}, relay ${log.relay()}`)
    }
    hiddenAt = undefined
    // Not on a computer: a tab in the background keeps its connection there, and dialing anew
    // would end the terminals and uploads on it.
    if (PHONE && hidden > KEPT_HIDDEN_MS) space.redial()
    else space.reconnectNow()
    woken?.()
  }
  const changed = () => log?.note(`network: now ${network()}`)
  // Before `wake`, which dials: the lines are in the order things happened.
  window.addEventListener('online', changed)
  window.addEventListener('offline', changed)
  window.addEventListener('online', wake)
  document.addEventListener('visibilitychange', wake)
  return () => {
    window.removeEventListener('online', changed)
    window.removeEventListener('offline', changed)
    window.removeEventListener('online', wake)
    document.removeEventListener('visibilitychange', wake)
  }
}
