// A text that runs long is cut until asked for, whole or cut again by a button under it.

import { type ReactNode, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'

/** `over`: how many lines are too many; `look`: the classes that cut it; `line`: a line's height in
 * pixels. */
export type Cut = { over: number; look: string; line: number }

type Props = {
  text: string
  /** What stands before its first word. */
  lead?: ReactNode
  cut: Cut
  /** On the text. */
  className?: string
  /** The look of the button, and its words: for all of the text, and for less of it again. */
  button: string
  labels: { all: string; less: string }
}

export function LongText({ text, lead, cut, className = '', button, labels }: Props) {
  const body = useRef<HTMLParagraphElement>(null)
  // Not measured yet, it is cut: where most run long, measuring then only adds their button.
  const [long, setLong] = useState<boolean>()
  const [all, setAll] = useState(false)
  const most = cut.over * cut.line
  // biome-ignore lint/correctness/useExhaustiveDependencies: another text, cut as the last was, is as high
  useLayoutEffect(() => {
    const p = body.current
    if (!p) return
    const measure = () => setLong(p.scrollHeight > most)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(p)
    return () => observer.disconnect()
  }, [text, most])
  const toggle = () => {
    flushSync(() => setAll(was => !was))
    // Cut again, a text may have its start out of sight, above.
    if (all) body.current?.scrollIntoView({ block: 'nearest' })
  }
  return (
    <>
      <p
        ref={body}
        className={`m-0 whitespace-pre-line [overflow-wrap:anywhere] ${className} ${long !== false && !all ? cut.look : ''}`}
      >
        {lead}
        {text}
      </p>
      {long ? (
        <button type="button" aria-expanded={all} onClick={toggle} className={button}>
          {all ? labels.less : labels.all}
        </button>
      ) : null}
    </>
  )
}
