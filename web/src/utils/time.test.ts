import { describe, expect, it } from 'vitest'
import { duration, since } from './time'

describe('since', () => {
  const now = 1_000_000_000

  it('formats relative elapsed time in English by default', () => {
    expect(since(now - 12_000, now)).toBe('12s')
    expect(since(now - 180_000, now, 'en')).toBe('3m')
    expect(since(now - 7_200_000, now, 'en')).toBe('2h')
    expect(since(now - 259_200_000, now, 'en')).toBe('3d')
  })

  it('formats relative elapsed time in Chinese for zh locales', () => {
    expect(since(now - 12_000, now, 'zh-CN')).toBe('12秒')
    expect(since(now - 180_000, now, 'zh-CN')).toBe('3分')
    expect(since(now - 7_200_000, now, 'zh-CN')).toBe('2小时')
    expect(since(now - 259_200_000, now, 'zh-CN')).toBe('3天')
  })
})

describe('duration', () => {
  it('formats durations in English and Chinese', () => {
    expect(duration(48_000)).toBe('48s')
    expect(duration(161_000, 'en')).toBe('2m 41s')
    expect(duration(3_780_000, 'en')).toBe('1h 3m')

    expect(duration(48_000, 'zh-CN')).toBe('48 秒')
    expect(duration(161_000, 'zh-CN')).toBe('2 分 41 秒')
    expect(duration(3_780_000, 'zh-CN')).toBe('1 小时 3 分')
  })
})
