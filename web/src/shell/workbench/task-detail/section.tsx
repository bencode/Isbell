// A part of the task pane: its heading, with how many it holds and anything it offers on the right.

import type { ReactNode } from 'react'

export function Section({
  title,
  n,
  right,
  children,
}: {
  title: string
  n?: number | undefined
  right?: ReactNode
  children: ReactNode
}) {
  return (
    <section className="border-b border-line px-[18px] pt-3 pb-3.5 last:border-b-0">
      <h3 className="m-0 mb-2 flex items-center gap-1.5 text-[12px] font-semibold text-faint">
        {title}
        {n !== undefined ? <span className="font-mono font-normal">{n}</span> : null}
        {right ? <span className="ml-auto font-normal">{right}</span> : null}
      </h3>
      {children}
    </section>
  )
}
