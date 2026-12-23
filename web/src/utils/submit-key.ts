import type { KeyboardEvent as ReactKeyboardEvent } from 'react'

/** Whether an input method is composing, whose keys these are; Safari tells of the ↵ that ends it by
 * its keyCode alone. */
export const composing = (e: { isComposing: boolean; keyCode: number }) => e.isComposing || e.keyCode === 229

/** ↵ submits a text field and ⇧↵ starts a new line; ⌘↵ (Ctrl+↵) submits as well. While an input
 * method is composing, ↵ picks its candidate instead. */
export const onSubmitKey = (submit: () => void) => (e: ReactKeyboardEvent<HTMLElement>) => {
  if (e.key !== 'Enter' || e.shiftKey || composing(e.nativeEvent)) return
  e.preventDefault()
  submit()
}
