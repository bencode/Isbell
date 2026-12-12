// Bringing an archive back, as the page does all it does: by handing an agent on its machine the
// command to run, then looking at that agent.

import { ChevronDown } from 'lucide-react'
import { useState } from 'react'
import { DropdownMenu } from '../../../components/menu'
import { useChoiceDispatch } from '../../../core/choices'
import { errorText, useI18n } from '../../../core/i18n'
import type { TargetCandidate } from '../../../model/choices'
import { usePeek } from '../peek'

export function RestoreButton({ mid, name }: { mid: string; name: string }) {
  const t = useI18n()
  const dispatch = useChoiceDispatch()
  const { open: peekAt } = usePeek()
  const [error, setError] = useState<string>()
  // Sending, the button waits: a second pick would hand the same command over again.
  const [sending, setSending] = useState(false)
  const targets = dispatch.candidates(mid)
  const send = async (target: TargetCandidate) => {
    setError(undefined)
    setSending(true)
    try {
      await dispatch.send(
        target,
        `Restore the archive ${name} with \`isbell archive restore ${name}\`, as isbell-tools says.`,
      )
      peekAt(target.placed)
    } catch (err) {
      setError(errorText(t, err))
    } finally {
      setSending(false)
    }
  }
  const style =
    'inline-flex h-[22px] items-center gap-1 rounded-md border border-line bg-raised px-1.5 text-[11.5px] text-accent outline-none'
  return (
    <span className="flex flex-none items-center gap-2">
      {error ? (
        <span className="max-w-[220px] truncate text-[11.5px] text-danger" title={error}>
          {error}
        </span>
      ) : null}
      {targets.length && !sending ? (
        <DropdownMenu
          trigger={
            <button
              type="button"
              className={`${style} cursor-pointer hover:bg-hover focus-visible:outline-2 focus-visible:outline-accent`}
            >
              {t('list.restore')}
              <ChevronDown size={11} />
            </button>
          }
          items={targets.map(target => ({ label: target.label, onClick: () => void send(target) }))}
        />
      ) : (
        <button
          type="button"
          disabled
          title={sending ? undefined : t('list.restore.noAgent')}
          className={`${style} cursor-not-allowed opacity-50`}
        >
          {t('list.restore')}
        </button>
      )}
    </span>
  )
}
