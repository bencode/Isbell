// The keys there are, listed by hand: one that changes is to be changed here too.

import type { ReactNode } from 'react'
import { Modal } from '../../components/dialog'
import { useI18n } from '../../core/i18n'
import { canRecord, VOICE_KEY } from '../../features/session/voice'
import { MAC } from '../../utils/command-key'

const COMMAND = MAC ? '⌘' : 'Ctrl'
const OPTION = MAC ? '⌥' : 'Alt'
const SHIFT = MAC ? '⇧' : 'Shift'
const ENTER = MAC ? '↩' : 'Enter'

const Keys = ({ of }: { of: string[] }) =>
  of.map(key => (
    <kbd
      key={key}
      className="min-w-[22px] rounded-[5px] border border-b-2 border-line-strong bg-bg px-1.5 text-center font-sans text-xs leading-[18px] text-text"
    >
      {key}
    </kbd>
  ))

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="m-0 mb-0.5 text-xs font-semibold text-faint">{title}</h3>
      <dl className="m-0">{children}</dl>
    </section>
  )
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-8 items-center justify-between gap-4">
      <dt className="text-[13.5px]">{label}</dt>
      <dd className="m-0 flex flex-none items-center gap-1 text-[12.5px] text-muted">{children}</dd>
    </div>
  )
}

export function Shortcuts({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const t = useI18n()
  return (
    <Modal open={open} onOpenChange={onOpenChange} title={t('keys.title')} closeLabel={t('close')}>
      <Section title={t('keys.anywhere')}>
        <Row label={t('keys.palette')}>
          <Keys of={[COMMAND, 'K']} />
        </Row>
        <Row label={t('keys.tab')}>
          <Keys of={[COMMAND]} />
          {t('keys.click')} {t('keys.or')}
          <Keys of={[COMMAND, ENTER]} />
        </Row>
        <Row label={t('keys.peekTab')}>
          <Keys of={[OPTION, ENTER]} />
        </Row>
        {/* The browser's own. */}
        <Row label={t('keys.history')}>
          <Keys of={MAC ? ['⌘', '['] : ['Alt', '←']} />
          <span className="w-1.5" />
          <Keys of={MAC ? ['⌘', ']'] : ['Alt', '→']} />
        </Row>
      </Section>
      <Section title={t('keys.reply')}>
        <Row label={t('keys.send')}>
          <Keys of={[ENTER]} />
        </Row>
        <Row label={t('keys.newline')}>
          <Keys of={[SHIFT, ENTER]} />
        </Row>
        <Row label={t('keys.mode')}>
          <Keys of={[SHIFT, 'Tab']} />
        </Row>
      </Section>
      <Section title={t('info.terminal')}>
        {canRecord() ? (
          <Row label={t('keys.voice')}>
            {t('keys.tap')}
            <Keys of={[VOICE_KEY]} />
          </Row>
        ) : null}
        <Row label={t('keys.link')}>
          <Keys of={[COMMAND]} />
          {t('keys.click')}
        </Row>
      </Section>
    </Modal>
  )
}
