import type { Terminal } from '@xterm/xterm'

/** xterm looks for what an input method typed 0 ms after its keydown (229), and never again. On an
 * iPhone, Sogou's word sometimes comes a few ms later and was lost; it is sent here, unless xterm sent
 * something since the key. Returns how to stop. */
export function sendLateInput(term: Pick<Terminal, 'textarea' | 'onData' | 'input'>) {
  let looked = false
  let sent = true
  const sending = term.onData(() => {
    sent = true
  })
  const keydown = (event: KeyboardEvent) => {
    if (event.keyCode !== 229 || event.isComposing) return
    looked = sent = false
    // xterm set its own timer first, on the same event.
    setTimeout(() => {
      looked = true
    }, 0)
  }
  const input = (event: Event) => {
    const { inputType, data, isComposing } = event as InputEvent
    if (inputType === 'insertText' && data && !isComposing && looked && !sent) term.input(data)
  }
  term.textarea?.addEventListener('keydown', keydown)
  term.textarea?.addEventListener('input', input)
  return () => {
    sending.dispose()
    term.textarea?.removeEventListener('keydown', keydown)
    term.textarea?.removeEventListener('input', input)
  }
}
