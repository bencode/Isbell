import { useState } from 'react'
import { Button } from '../button'

export type CopyLabels = { copy: string; copied: string }

/** Text to use elsewhere, such as a shell command, with a copy button; `primary` where copying it is
 * what to do first. */
export function Command({
  text,
  labels,
  primary = false,
}: {
  text: string
  labels: CopyLabels
  primary?: boolean
}) {
  const [copied, setCopied] = useState(false)
  const copy = () =>
    navigator.clipboard.writeText(text).then(
      () => setCopied(true),
      err => console.error('could not copy', err),
    )
  return (
    <div className="flex items-center gap-3 rounded-lg border border-line bg-bg py-1.5 pr-1.5 pl-3.5">
      <code className="min-w-0 flex-1 font-mono text-[13px] wrap-anywhere">{text}</code>
      <Button variant={primary ? 'primary' : 'default'} size="small" className="flex-none" onClick={copy}>
        {copied ? labels.copied : labels.copy}
      </Button>
    </div>
  )
}
