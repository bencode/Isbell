// The interface's language: a translator for the strings the app's entry hands in (see
// locales/). `{name}` placeholders are filled by t().

import { createContext, type ReactNode, useContext, useEffect, useMemo } from 'react'
import type { AssetPreviewLabels } from '../components/asset-preview'
import type { Key } from '../locales/en'
import { CallError } from '../model/streams'
import { useLocal } from './prefs'

export type { Key }

export type Lang = 'en' | 'zh'
export type Catalog = Record<Key, string>
export type T = ((key: Key, vars?: Record<string, string | number>) => string) & {
  /** Whether a key built at runtime, such as an error code's, has a sentence. */
  has: (key: string) => key is Key
  /** The language shown, as dates and times are written in it. */
  locale: string
}

const I18nContext = createContext<T | null>(null)

/** Puts the translator in reach of useI18n, from the interface's strings the app's entry passes in. It
 * alone reads the settings for the language: the many that use it are drawn again only as that changes. */
export function I18nProvider({
  messages,
  children,
}: {
  messages: Record<Lang, Catalog>
  children: ReactNode
}) {
  const lang = resolveLang(useLocal().prefs.lang)
  useEffect(() => {
    document.documentElement.lang = LOCALES[lang]
  }, [lang])
  const t = useMemo(() => translator(messages[lang], lang), [messages, lang])
  return <I18nContext.Provider value={t}>{children}</I18nContext.Provider>
}

const resolveLang = (lang: 'system' | Lang): Lang =>
  lang === 'system' ? (navigator.language.toLowerCase().startsWith('zh') ? 'zh' : 'en') : lang

const LOCALES: Record<Lang, string> = { en: 'en', zh: 'zh-CN' }

const translator = (catalog: Catalog, lang: Lang): T =>
  Object.assign(
    (key: Key, vars: Record<string, string | number> = {}) =>
      catalog[key].replace(/\{(\w+)\}/g, (m, name: string) => String(vars[name] ?? m)),
    { has: (key: string): key is Key => key in catalog, locale: LOCALES[lang] },
  )

/** The translator for the language chosen in settings, or the browser's. */
export function useI18n(): T {
  const t = useContext(I18nContext)
  if (!t) throw new Error('useI18n needs an I18nProvider')
  return t
}

/** Labels the pure UI components take: close, and copy for commands. */
export const uiLabels = (t: T) => ({ close: t('close'), copy: t('copy'), copied: t('copied') })

/** Labels for the shared asset preview dialog and zoom canvas. */
export const previewLabels = (t: T): AssetPreviewLabels => ({
  open: t('files.diagramOpen'),
  zoomIn: t('files.zoomIn'),
  zoomOut: t('files.zoomOut'),
  fit: t('files.fit'),
  actual: t('files.actualSize'),
  close: t('close'),
  hint: t('files.zoomHint'),
  loadFailed: t('files.imageFailed'),
})

const EFFORT_KEYS: Readonly<Record<string, Key>> = {
  off: 'effort.off',
  none: 'effort.none',
  minimal: 'effort.minimal',
  low: 'effort.low',
  medium: 'effort.medium',
  high: 'effort.high',
  xhigh: 'effort.xhigh',
  max: 'effort.max',
}

/** A known thinking-effort name in the current language, falling back to what the agent printed. */
export function effortLabel(t: T, effort: string): string {
  const lower = effort.toLowerCase()
  const key = Object.hasOwn(EFFORT_KEYS, lower) ? EFFORT_KEYS[lower] : undefined
  return key ? t(key) : effort
}

/** A call's failure as a sentence; codes without one show the machine's own message. */
export function errorText(t: T, err: unknown): string {
  if (!(err instanceof CallError)) {
    console.error(err)
    return t('error.unknown', { msg: String(err) })
  }
  const key = `error.${err.code}`
  return t.has(key) ? t(key, { msg: err.message }) : t('error.unknown', { msg: err.message })
}
