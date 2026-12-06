// Hooks and isbell-tools skill status for a machine: read on demand while the machine panel is open,
// with copyable install/update commands where anything is missing or behind.

import { RotateCw } from 'lucide-react'
import { useState } from 'react'
import { Command } from '../../components/command'
import { useI18n } from '../../core/i18n'
import { useMachineSetup } from '../../core/machine-setup'
import { AGENT_LABEL, type AgentSetup, type SkillState } from '../../model/setup-check'
import type { MachineEntry } from '../../model/space'

const TOGGLE =
  'cursor-pointer border-0 bg-transparent p-0 text-xs text-accent underline underline-offset-2 hover:opacity-80 focus-visible:outline-2 focus-visible:outline-accent'

function AgentRow({ item }: { item: AgentSetup }) {
  const t = useI18n()
  const [expanded, setExpanded] = useState(false)
  const labels = { copy: t('copy'), copied: t('copied') }
  const name = AGENT_LABEL[item.agent]

  const status = (() => {
    if (item.hook.state === 'unreadable')
      return { text: t('setup.unreadable'), tone: 'text-danger', autoOpen: false }
    if (item.hook.state === 'outdated')
      return { text: t('setup.outdated'), tone: 'text-warn', autoOpen: true }
    if (item.hook.state === 'missing')
      return { text: t('setup.missing'), tone: 'text-muted', autoOpen: false }
    if (item.herdrMissing) return { text: t('setup.herdrMissing'), tone: 'text-warn', autoOpen: true }
    return { text: t('setup.current'), tone: 'text-ok', autoOpen: false }
  })()

  const showCommand = Boolean(item.command && (status.autoOpen || expanded))

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium text-text">{name}</span>
        <span className="flex items-center gap-2 text-xs">
          <span className={status.tone}>{status.text}</span>
          {item.command && !status.autoOpen ? (
            <button type="button" onClick={() => setExpanded(v => !v)} className={TOGGLE}>
              {expanded ? t('setup.hideCommand') : t('setup.showCommand')}
            </button>
          ) : null}
        </span>
      </div>
      {showCommand && item.command ? <Command text={item.command} labels={labels} /> : null}
    </div>
  )
}

function SkillRow({ skill }: { skill: SkillState }) {
  const t = useI18n()
  const [expanded, setExpanded] = useState(false)
  const labels = { copy: t('copy'), copied: t('copied') }

  if (skill.state === 'current') {
    return (
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-xs text-text">isbell-tools</span>
        <span className="font-mono text-xs text-ok">v{skill.version}</span>
      </div>
    )
  }
  if (skill.state === 'checkout') {
    return (
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-xs text-text">isbell-tools</span>
        <span className="text-xs text-muted">{t('setup.skillCheckout')}</span>
      </div>
    )
  }
  if (skill.state === 'outdated') {
    return (
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono text-xs text-text">isbell-tools</span>
          <span className="font-mono text-xs text-warn">
            {skill.version} → {skill.latest}
          </span>
        </div>
        <Command text={skill.command} labels={labels} />
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-xs text-text">isbell-tools</span>
        <span className="flex items-center gap-2 text-xs">
          <span className="text-muted">{t('setup.notInstalled')}</span>
          <button type="button" onClick={() => setExpanded(v => !v)} className={TOGGLE}>
            {expanded ? t('setup.hideCommand') : t('setup.showCommand')}
          </button>
        </span>
      </div>
      {expanded ? <Command text={skill.command} labels={labels} /> : null}
    </div>
  )
}

export function SetupSection({ entry }: { entry: MachineEntry }) {
  const t = useI18n()
  const { setup, checking, error, refresh } = useMachineSetup(entry, entry.online)
  const anyMissing = setup?.agents.some(a => a.hook.state === 'missing') ?? false

  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <h2 className="m-0 text-[11px] font-semibold tracking-[0.04em] text-faint uppercase">
          {t('setup.title')}
        </h2>
        <button
          type="button"
          onClick={refresh}
          disabled={checking}
          aria-label={t('setup.checkAgain')}
          title={t('setup.checkAgain')}
          className="inline-flex cursor-pointer items-center gap-1 rounded border-0 bg-transparent px-1 py-0.5 text-[11px] text-faint hover:bg-hover hover:text-text focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-default disabled:opacity-60"
        >
          <RotateCw size={11} className={checking ? 'animate-spin motion-reduce:animate-none' : ''} />
          {t('setup.checkAgain')}
        </button>
      </div>
      {setup ? (
        <div className="flex flex-col gap-2.5">
          {setup.agents.map(item => (
            <AgentRow key={item.agent} item={item} />
          ))}
          <SkillRow skill={setup.skill} />
          {anyMissing ? (
            <p className="m-0 text-[11.5px] leading-snug text-faint">{t('setup.customDirHint')}</p>
          ) : null}
          {error ? <p className="m-0 text-xs text-muted">{t('setup.checkFailed')}</p> : null}
        </div>
      ) : error ? (
        <p className="m-0 text-xs text-muted">{t('setup.checkFailed')}</p>
      ) : checking ? (
        <p className="m-0 text-xs text-faint">{t('setup.checking')}</p>
      ) : null}
    </section>
  )
}
