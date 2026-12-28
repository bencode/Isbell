// Whether a machine upgrades by itself: a small file on it, which its gateway looks at every so often.

import { useEffect, useState } from 'react'
import { errorText, useI18n } from '../../core/i18n'
import { useSpace } from '../../core/space'
import { isMissing, read, writeText } from '../../model/files/remote'
import type { MachineEntry } from '../../model/space'
import { isWindows } from '../../model/state'
import { behind, UPGRADE_METHOD } from '../../model/upgrade'

const FILE = '~/.isbell/auto-upgrade'
/** The first isbell that looks at the file. */
const SINCE = '0.23.0'

/** `newer`: the machine is told of a newer version. Without one, only a machine that upgrades by itself
 * says so, to be told to stop. */
export function AutoUpgrade({ entry, newer }: { entry: MachineEntry; newer: boolean }) {
  const t = useI18n()
  const { openStream } = useSpace()
  const [on, setOn] = useState<boolean>()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const { machine, caps } = entry.state
  const able =
    entry.online &&
    !isWindows(entry.state) &&
    caps.methods.includes(UPGRADE_METHOD) &&
    !behind(machine.version, SINCE)

  useEffect(() => {
    if (!able) return
    read(openStream, machine.id, FILE, 16).then(
      ({ bytes }) => setOn(new TextDecoder().decode(bytes).trim() === 'on'),
      (err: unknown) => {
        if (isMissing(err)) return setOn(false)
        console.error('could not read whether the machine upgrades by itself', machine.id, err)
      },
    )
  }, [able, openStream, machine.id])

  const change = (next: boolean) => {
    setBusy(true)
    setProblem('')
    writeText(openStream, machine.id, FILE, next ? 'on\n' : 'off\n')
      .then(
        () => setOn(next),
        (err: unknown) => setProblem(errorText(t, err)),
      )
      .finally(() => setBusy(false))
  }

  // Once shown it stays: what was just unticked can be ticked again.
  const [shown, setShown] = useState(false)
  if (able && !shown && (on || (newer && on !== undefined))) setShown(true)
  if (!able || !shown) return null
  return (
    <div className={`flex flex-col gap-1 ${newer ? '' : 'border-t border-line pt-3.5'}`}>
      <label className="flex cursor-pointer items-start gap-2">
        <input
          type="checkbox"
          className="m-0 mt-[3px] flex-none accent-accent"
          checked={!!on}
          disabled={busy}
          onChange={e => change(e.target.checked)}
        />
        <span>
          {t('upgrade.auto')}
          <span className="block text-xs text-muted">{t('upgrade.autoHint')}</span>
        </span>
      </label>
      {problem ? <p className="m-0 text-xs text-danger">{problem}</p> : null}
    </div>
  )
}
