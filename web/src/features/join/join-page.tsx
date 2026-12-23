// Joining a space: paste the key, or open a link carrying it as #k=…

import { SquareTerminal } from 'lucide-react'
import { useState } from 'react'
import { Button } from '../../components/button'
import { Command } from '../../components/command'
import { type Key, uiLabels, useI18n } from '../../core/i18n'
import { updateLocal } from '../../core/prefs'
import { KeyError, parseKey } from '../../model/identity'
import { INSTALL, INSTALL_WINDOWS } from '../../model/upgrade'

/** Takes a key from a `#k=` link and clears it from the address bar and history at once. */
export function takeKeyFromLink(): string | null {
  const match = /^#k=(.+)$/.exec(window.location.hash)
  if (!match?.[1]) return null
  history.replaceState(history.state, '', window.location.pathname + window.location.search)
  return decodeURIComponent(match[1])
}

const REPO = 'https://github.com/bencode/Isbell'

const REASON: Record<KeyError['reason'], Key> = {
  prefix: 'join.prefix',
  encoding: 'join.encoding',
  checksum: 'join.checksum',
}

export function Join({
  rejected,
  initial,
  onJoined,
}: {
  rejected: boolean
  initial: string | null
  onJoined: () => void
}) {
  const t = useI18n()
  const { key, setKey, problem, join } = useJoin({ rejected, initial, onJoined })
  return (
    <div className="flex h-full flex-col items-center gap-4 overflow-y-auto px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))]">
      <form
        className="mt-auto flex w-[min(480px,100%)] flex-col gap-4 rounded-xl border border-line bg-raised p-6"
        onSubmit={e => {
          e.preventDefault()
          join()
        }}
      >
        <span className="flex items-center gap-2 font-bold">
          <SquareTerminal size={20} className="text-accent" aria-hidden="true" />
          Isbell
        </span>
        <h1 className="m-0 text-xl font-semibold">{t('join.title')}</h1>
        <p className="m-0 text-muted">{t('join.body')}</p>
        <label className="flex flex-col gap-1.5">
          <span className="text-[13px] font-semibold">{t('join.key')}</span>
          <input
            // biome-ignore lint/a11y/noAutofocus: joining is the only thing to do here.
            autoFocus
            type="password"
            name="password"
            autoComplete="current-password"
            value={key}
            onChange={e => setKey(e.target.value)}
            placeholder="isbk1-…"
            spellCheck={false}
            className="h-[38px] rounded-lg border border-line bg-bg px-3 font-mono text-[13px] text-text outline-none focus:outline-2 focus:outline-accent"
          />
        </label>
        {problem ? (
          <p className="m-0 text-danger">{t(problem)}</p>
        ) : (
          <p className="m-0 text-[13px] text-muted">{t('join.save')}</p>
        )}
        <div className="flex justify-end">
          <Button type="submit" variant="primary" disabled={!key.trim()}>
            {t('join.go')}
          </Button>
        </div>
      </form>
      <NewHere />
    </div>
  )
}

/** The key being typed, checked, then kept: joining is the app seeing it in this browser's local
 * settings. `problem` is what is wrong with it, until it is changed. */
export function useJoin({
  rejected = false,
  initial = null,
  onJoined,
}: {
  rejected?: boolean
  initial?: string | null
  onJoined?: () => void
}) {
  const [key, setKey] = useState(initial ?? '')
  const [problem, setProblem] = useState<Key | null>(rejected ? 'join.rejected' : null)
  const join = () => {
    try {
      const id = parseKey(key)
      updateLocal(() => ({ key: id.key }))
      onJoined?.()
    } catch (err) {
      if (!(err instanceof KeyError)) throw err
      setProblem(REASON[err.reason])
    }
  }
  const change = (next: string) => {
    setKey(next)
    setProblem(null)
  }
  return { key, setKey: change, problem, join }
}

/** For someone without a key yet: what Isbell is, and the steps that give them one. */
function NewHere() {
  const t = useI18n()
  const labels = uiLabels(t)
  return (
    <section className="mb-auto flex w-[min(480px,100%)] flex-col gap-3 rounded-xl border border-line p-6">
      <h2 className="m-0 text-base font-semibold">{t('join.new')}</h2>
      <p className="m-0 text-muted">{t('join.what')}</p>
      <ol className="m-0 flex list-decimal flex-col gap-2.5 pl-5 marker:text-faint">
        <li>
          {t('join.install')}{' '}
          <a
            href={`${REPO}/blob/main/docs/install.md`}
            target="_blank"
            rel="noreferrer"
            className="text-accent"
          >
            {t('join.readme')}
          </a>
          <div className="mt-1.5">
            <Command text={INSTALL} labels={labels} />
          </div>
          <p className="mt-2 mb-0 text-[13px] text-muted">{t('join.windows')}</p>
          <div className="mt-1.5">
            <Command text={INSTALL_WINDOWS} labels={labels} />
          </div>
        </li>
        <li>
          {t('join.init')}
          <div className="mt-1.5">
            <Command text="isbell space init" labels={labels} />
          </div>
        </li>
        <li>
          {t('join.gateway')}
          <div className="mt-1.5">
            <Command text="isbell gateway install" labels={labels} />
          </div>
          <p className="mt-1.5 mb-0 text-[13px] text-muted">{t('join.gatewayWindows')}</p>
        </li>
      </ol>
      <p className="m-0 text-[13px] text-muted">{t('join.then')}</p>
    </section>
  )
}
