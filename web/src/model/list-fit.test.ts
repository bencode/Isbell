import { describe, expect, test } from 'vitest'
import { foldedIdle, listFit, listHeight } from './list-fit'

const solo = (n: number) => Array<number>(n).fill(1)

describe('listHeight', () => {
  test('rows, their teams and machines with the gaps between them', () => {
    // A team of three and one alone, under a heading: 24 + 4 + (3·44 + 2·2) + 4 + 44.
    expect(listHeight([{ heading: true, blocks: [3, 1] }], 44)).toBe(212)
    // Two machines, each a row under its name: 2·(24 + 4 + 28) + 12.
    expect(
      listHeight(
        [
          { heading: true, blocks: [1] },
          { heading: true, blocks: [1] },
        ],
        28,
      ),
    ).toBe(124)
    // Fourteen alone, no heading: 14·44 + 13·4.
    expect(listHeight([{ heading: false, blocks: solo(14) }], 44)).toBe(668)
  })
})

describe('listFit', () => {
  test('two lines while they fit, then one, then those standing by folded', () => {
    expect(listFit(668, [{ heading: false, blocks: solo(14) }])).toEqual({ compact: false, foldIdle: false })
    expect(listFit(650, [{ heading: false, blocks: solo(14) }])).toEqual({ compact: true, foldIdle: false })
    expect(listFit(600, [{ heading: false, blocks: solo(28) }])).toEqual({ compact: true, foldIdle: true })
  })

  test('all fits before the height is known', () => {
    expect(listFit(undefined, [{ heading: false, blocks: solo(100) }])).toEqual({
      compact: false,
      foldIdle: false,
    })
  })
})

describe('foldedIdle', () => {
  const blocks = ['asks', 'idle', 'looked', 'idle2']
  const standing = (b: string) => b !== 'asks'
  const looked = (b: string) => b === 'looked'
  const fold = { compact: true, foldIdle: true }

  test('those standing by fold for want of room, but the one looked at', () => {
    expect(foldedIdle(blocks, { fit: fold, all: true, standing, looked })).toEqual(['idle', 'idle2'])
  })

  test('none fold with room, nor under a filter, which shows each it picks', () => {
    expect(
      foldedIdle(blocks, { fit: { compact: true, foldIdle: false }, all: true, standing, looked }),
    ).toEqual([])
    expect(foldedIdle(blocks, { fit: fold, all: false, standing, looked })).toEqual([])
  })
})
