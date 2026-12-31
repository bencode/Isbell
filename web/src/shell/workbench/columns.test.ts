import { expect, test } from 'vitest'
import { givenBack, listNoted, openedList, roomFor, withoutAgents, withWidth } from './columns'

test('a column opens out of the workspace alone', () => {
  // 1000 pixels: the workspace 500, the tasks 300, the messages 200.
  const layout = { list: 0, main: 50, tasks: 30, messages: 20 }
  const open = withWidth(layout, 'list', 250, 1000)
  expect(open).toEqual({ list: 25, main: 25, tasks: 30, messages: 20 })
  expect(withWidth(open, 'list', 0, 1000)).toEqual(layout)
})

test.each([
  ['as wide as wanted', 268, 0, 500, 268],
  ['narrower, leaving the workspace its least', 268, 0, 380, 180],
  ['wider again, where it was cut short', 268, 180, 400, 268],
  ['not at all, where little is left', 268, 0, 290, undefined],
])('the sessions open %s', (_, want, now, main, width) => {
  expect(roomFor(want, now, main)).toBe(width)
})

test.each([
  ['with room, as wide as wanted, out of the workspace', [0, 500, 300, 200], [250, 250, 300, 200]],
  ['with less, narrower', [0, 350, 350, 300], [150, 200, 350, 300]],
  ['with too little, at their least, the widest giving', [0, 250, 390, 360], [100, 200, 340, 360]],
  ['with too little and one narrow, folding none', [0, 200, 120, 680], [100, 200, 120, 580]],
  ['with two that have to give', [0, 200, 150, 170], [100, 200, 120, 100]],
])('opened by hand, %s; folded, all is as before', (_, before, after) => {
  const total = before.reduce((a, b) => a + b)
  const layout = (px: number[]) =>
    Object.fromEntries(
      ['list', 'main', 'tasks', 'messages'].map((id, i) => [id, ((px[i] ?? 0) / total) * 100]),
    )
  const px = (of: Record<string, number>) => Object.values(of).map(v => Math.round((v * total) / 100))
  const opened = openedList(layout(before), 250, total)
  expect(px(opened.layout)).toEqual(after)
  expect(px(givenBack(withWidth(opened.layout, 'list', 0, total), opened.taken, total))).toEqual(before)
})

test("what was taken goes back only to a column still open, and never the workspace's least", () => {
  const back = givenBack({ list: 0, main: 24, tasks: 0, messages: 76 }, { tasks: 50, messages: 50 }, 1000)
  expect(back).toEqual({ list: 0, main: 20, tasks: 0, messages: 80 })
})

test.each([
  ['dragged', 30, 268, true, { shut: false, width: 300 }],
  ['dragged shut', 0, 268, true, { shut: true, width: undefined }],
  ['left as they are, another column dragged', 17.7, 177, true, undefined],
  ['folded by a narrow window', 0, 268, false, undefined],
])('the sessions %s', (_, list, were, byUser, keep) => {
  const noted = listNoted({ list, main: 100 - list }, were, 1000, byUser)
  expect(noted).toEqual({ px: list * 10, ...(keep && { keep }) })
})

test('columns kept beside the agents keep their widths without them', () => {
  expect(withoutAgents({ list: 20, main: 40, agents: 25, tasks: 15, messages: 0 })).toEqual({
    list: 20,
    main: 65,
    tasks: 15,
    messages: 0,
  })
})
