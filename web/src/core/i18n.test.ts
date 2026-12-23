import { describe, expect, it } from 'vitest'
import { messages } from '../locales'
import { effortLabel, type Key, type T } from './i18n'

const makeT = (lang: 'en' | 'zh'): T => {
  const catalog = messages[lang]
  return Object.assign(
    (key: Key, vars: Record<string, string | number> = {}) =>
      catalog[key].replace(/\{(\w+)\}/g, (m, name: string) => String(vars[name] ?? m)),
    { has: (key: string): key is Key => key in catalog, locale: lang === 'zh' ? 'zh-CN' : 'en' },
  )
}

describe('effortLabel', () => {
  it('translates known effort levels including off and none in Chinese', () => {
    const zh = makeT('zh')
    expect(effortLabel(zh, 'off')).toBe('关闭')
    expect(effortLabel(zh, 'none')).toBe('无')
    expect(effortLabel(zh, 'minimal')).toBe('极低')
    expect(effortLabel(zh, 'low')).toBe('低')
    expect(effortLabel(zh, 'medium')).toBe('中')
    expect(effortLabel(zh, 'high')).toBe('高')
    expect(effortLabel(zh, 'HIGH')).toBe('高')
    expect(effortLabel(zh, 'xhigh')).toBe('极高')
    expect(effortLabel(zh, 'max')).toBe('最高')
  })

  it('does not collide with effort.hint or prototype properties and keeps unknown values as-is', () => {
    const zh = makeT('zh')
    expect(effortLabel(zh, 'hint')).toBe('hint')
    expect(effortLabel(zh, 'constructor')).toBe('constructor')
    expect(effortLabel(zh, 'turbo')).toBe('turbo')
  })
})
