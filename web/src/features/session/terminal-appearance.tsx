// The terminal's Aa: its text size and theme, kept for every desktop terminal.

import { Check } from 'lucide-react'
import {
  AppearancePopover,
  Setting,
  TextSizeSetting,
} from '../../components/renderers/markdown/appearance-control'
import { useI18n } from '../../core/i18n'
import { setTerminal, useLocal, useSystemDark } from '../../core/prefs'
import {
  resolveTerminalTheme,
  TERMINAL_FONT_SIZE,
  TERMINAL_THEMES,
  type TerminalTheme,
  terminalLook,
} from '../../model/terminal-appearance'

const THEME_LABEL: Record<TerminalTheme, 'files.themeAuto' | 'files.themeLight' | 'files.themeDark'> = {
  auto: 'files.themeAuto',
  light: 'files.themeLight',
  dark: 'files.themeDark',
}

/** The desktop terminal's current appearance and resolved look, live with app and OS theme changes. */
export function useTerminalAppearance() {
  const { prefs, terminal } = useLocal()
  const systemDark = useSystemDark()
  const autoResolved = resolveTerminalTheme('auto', prefs.theme, systemDark)
  const resolved = terminal.theme === 'auto' ? autoResolved : terminal.theme
  const look = terminalLook(resolved)
  return { appearance: terminal, resolved, look, autoResolved }
}

export function TerminalAppearanceControl() {
  const t = useI18n()
  const { appearance, autoResolved } = useTerminalAppearance()
  return (
    <AppearancePopover label={t('terminal.appearance')}>
      <TextSizeSetting
        value={appearance.fontSize}
        min={TERMINAL_FONT_SIZE.min}
        max={TERMINAL_FONT_SIZE.max}
        label={t('files.textSize')}
        onChange={fontSize => setTerminal({ fontSize })}
      />
      <Setting legend={t('files.theme')}>
        <div className="grid grid-cols-3 gap-2">
          {TERMINAL_THEMES.map(theme => {
            const preview = terminalLook(theme === 'auto' ? autoResolved : theme).palette
            const active = appearance.theme === theme
            return (
              <button
                key={theme}
                type="button"
                aria-pressed={active}
                onClick={() => setTerminal({ theme })}
                className="flex cursor-pointer flex-col items-center gap-1 border-0 bg-transparent p-0 text-[11.5px] text-muted aria-pressed:text-text"
              >
                <span
                  style={{ backgroundColor: preview.background, color: preview.foreground }}
                  className={`relative grid h-10 w-full place-items-center rounded-md border font-mono text-[13px] ${active ? 'border-accent outline-2 outline-accent' : 'border-line'}`}
                >
                  &gt;_
                  {active ? (
                    <Check size={12} style={{ color: preview.cursor }} className="absolute top-1 right-1" />
                  ) : null}
                </span>
                {t(THEME_LABEL[theme])}
              </button>
            )
          })}
        </div>
      </Setting>
    </AppearancePopover>
  )
}
