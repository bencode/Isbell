import { beforeEach, expect, test, vi } from 'vitest'

beforeEach(() => vi.resetModules())

test('the lines come oldest first, each at its time, under the version', async () => {
  vi.useFakeTimers({ now: Date.UTC(2026, 11, 28, 3, 10, 2, 114) })
  try {
    const { linkLog, linkNote } = await import('./link-log')
    linkNote('dial, 0 failed before')
    vi.advanceTimersByTime(276)
    linkNote('open: 276 ms after the dial')
    expect(linkLog('0.22.0')).toBe(
      [
        'Isbell web 0.22.0',
        '2026-12-28T03:10:02.114Z dial, 0 failed before',
        '2026-12-28T03:10:02.390Z open: 276 ms after the dial',
      ].join('\n'),
    )
  } finally {
    vi.useRealTimers()
  }
})

test('only the latest 300 are kept', async () => {
  const { linkLog, linkNote } = await import('./link-log')
  for (let n = 1; n <= 301; n++) linkNote(`line ${n}`)
  const [, ...lines] = linkLog('0.22.0').split('\n')
  expect(lines.length).toBe(300)
  expect(lines[0]).toMatch(/ line 2$/)
  expect(lines.at(-1)).toMatch(/ line 301$/)
})
