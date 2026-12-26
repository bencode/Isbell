// The connection of a page come back to, or online again: made sure of at once, rather than at its
// next try.

import type { Space } from '../model/space'
import { PHONE } from '../utils/phone'

/** A phone cuts the connection of a page left this long, often without the page being told. */
const KEPT_HIDDEN_MS = 10_000

/** Reconnects `space` whenever the page is back, then calls `woken`; returns how to stop. */
export function reconnectOnReturn(space: Pick<Space, 'reconnectNow' | 'redial'>, woken?: () => void) {
  const visible = () => document.visibilityState === 'visible'
  let hiddenAt = visible() ? undefined : Date.now()
  const wake = () => {
    if (!visible()) {
      hiddenAt ??= Date.now()
      return
    }
    const hidden = hiddenAt === undefined ? 0 : Date.now() - hiddenAt
    hiddenAt = undefined
    // Not on a computer: a tab in the background keeps its connection there, and dialing anew
    // would end the terminals and uploads on it.
    if (PHONE && hidden > KEPT_HIDDEN_MS) space.redial()
    else space.reconnectNow()
    woken?.()
  }
  window.addEventListener('online', wake)
  document.addEventListener('visibilitychange', wake)
  return () => {
    window.removeEventListener('online', wake)
    document.removeEventListener('visibilitychange', wake)
  }
}
