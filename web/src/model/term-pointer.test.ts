import { expect, test } from 'vitest'
import { cellAt, isClick, modifiersOf, turnWheel } from './term-pointer'

test('small deltas add up to whole lines, and what is short of one carries over', () => {
  const pixels = (deltaY: number) => ({ deltaY, deltaMode: 0 })
  const first = turnWheel(0, pixels(-10), 17, 40)
  expect(first.notches).toBeCloseTo(0)
  expect(first.left).toBe(-10)
  expect(turnWheel(first.left, pixels(-10), 17, 40)).toEqual({ notches: -1, left: -3 })
  expect(turnWheel(0, { deltaY: 3, deltaMode: 1 }, 17, 40).notches).toBe(3)
  expect(turnWheel(0, { deltaY: 1, deltaMode: 2 }, 17, 40).notches).toBe(40)
})

test('the cell under a point counts from 0 and stays within the terminal', () => {
  const box = { left: 10, top: 20, width: 800, height: 400 }
  const size = { cols: 80, rows: 20 }
  expect(cellAt({ x: 10, y: 20 }, box, size)).toEqual({ column: 0, row: 0 })
  expect(cellAt({ x: 810, y: 420 }, box, size)).toEqual({ column: 79, row: 19 })
  expect(cellAt({ x: 415, y: 221 }, box, size)).toEqual({ column: 40, row: 10 })
  expect(cellAt({ x: 0, y: 900 }, box, size)).toEqual({ column: 0, row: 19 })
})

test('a click is let go where it began, with nothing selected and no link asked for', () => {
  const at = { column: 3, row: 4 }
  expect(isClick(at, { column: 3, row: 4 }, false, false)).toBe(true)
  expect(isClick(at, { column: 4, row: 4 }, false, false)).toBe(false)
  expect(isClick(at, at, true, false)).toBe(false)
  expect(isClick(at, at, false, true)).toBe(false)
})

test('the keys held, as herdr reads them', () => {
  expect(modifiersOf({ shiftKey: false, ctrlKey: false, altKey: false })).toBe(0)
  expect(modifiersOf({ shiftKey: true, ctrlKey: true, altKey: true })).toBe(7)
  expect(modifiersOf({ shiftKey: false, ctrlKey: true, altKey: false })).toBe(2)
})
