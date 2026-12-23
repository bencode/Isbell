// The shortcuts of model/shortcuts as this browser's keyboard has them.

import { useEffect, useRef } from 'react'
import { comboKeys, type KeyLike, matches, OURS, type ShortcutId } from '../model/shortcuts'

export const MAC = /Mac|iPhone|iPad/.test(navigator.platform)

export const pressed = (e: KeyLike, id: ShortcutId) => OURS[id].keys.some(combo => matches(combo, e, MAC))

/** As a hint names it: ⌘K on a Mac, Ctrl+K elsewhere. */
export const keysText = (id: ShortcutId) => comboKeys(OURS[id].keys[0], MAC).join(MAC ? '' : '+')

/** Does `act` when the shortcut is pressed anywhere on the page, a text field or the terminal too;
 * once, however long it is held. While `on` is false the key is left alone. */
export function useShortcut(id: ShortcutId, act: () => void, on = true) {
  const latest = useRef(act)
  latest.current = act
  useEffect(() => {
    if (!on) return
    const onKey = (e: KeyboardEvent) => {
      if (!pressed(e, id)) return
      e.preventDefault()
      // Not stopImmediatePropagation: one press may be for two, as ⌘/ closes the palette and opens the list.
      e.stopPropagation()
      if (!e.repeat) latest.current()
    }
    // Caught on the way down, before the terminal or an editor can take it.
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [id, on])
}
