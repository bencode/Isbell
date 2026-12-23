import type { KeyboardEvent as ReactKeyboardEvent } from 'react'
import { composing } from '../model/shortcuts'

/** ↵ submits a text field and ⇧↵ starts a new line; ⌘↵ (Ctrl+↵) submits as well. While an input
 * method is composing, ↵ picks its candidate instead. */
export const onSubmitKey = (submit: () => void) => (e: ReactKeyboardEvent<HTMLElement>) => {
  if (e.key !== 'Enter' || e.shiftKey || composing(e.nativeEvent)) return
  e.preventDefault()
  submit()
}
