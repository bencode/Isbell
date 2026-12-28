import { expect, test } from 'vitest'
import { answerCodex, type CodexAnswer } from './menu-keys'
import { parseTerminalPrompt } from './terminal-prompt'

const rule = '─'.repeat(40)
const box = `• Working\n\n${rule}\n› Ask Codex to do anything\n${rule}\n  GPT-6.3 Astra default`
const approval = [
  '  Would you like to run the following command?',
  '',
  '  $ make',
  '',
  '› 1. Yes, proceed (y)',
  '  2. No, and tell Codex what to do differently (esc)',
  '',
  '  Press enter to confirm or esc to cancel',
].join('\n')
const closed = (asked = 'Which color?') =>
  `? ${asked}\n\n  • Red\n  • Green\n\n• Queued follow-up inputs\n  ? 1 question\n    ⇧← to answer\n\n${box.slice(11)}`
const opened = (on = 1, words = ['Other'], asked = 'Which color?') => {
  const rows = ['1. Red', '2. Green', `3. ${words[0]}`].map((r, i) => `  ${i + 1 === on ? '›' : ' '} ${r}`)
  const more = words.slice(1).map(w => `       ${w}`)
  const lines = ['• Queued follow-up inputs', '', `  ${asked}`, '', ...rows, ...more]
  return [...lines, '', '  enter submit   ⌃] skip   ⇧→ main prompt'].join('\n')
}

/** Answers the question as first shown, on a terminal whose screen turns to `then[i]` at the i-th
 * sending of keys, and stays there; what was sent, and what came of it. */
async function answered(then: string[], answer?: CodexAnswer, first = closed()) {
  const shown = parseTerminalPrompt(closed())
  if (!shown) throw new Error('nothing shown')
  let screen = first
  const sent: string[] = []
  const io = {
    read: async () => screen,
    send: async (keys: string[]) => {
      screen = then[sent.length] ?? screen
      sent.push(keys.join(' '))
    },
    pause: async () => {},
    live: () => true,
  }
  const { end, now } = await answerCodex(io, parseTerminalPrompt, shown, answer)
  return { sent, end, now }
}

test("a Codex question is opened, and an option's keys sent together, from where the cursor is", async () => {
  expect(await answered([opened(1), box], { option: 1 })).toMatchObject({
    sent: ['shift+left', 'down enter'],
    end: 'taken',
  })
  expect((await answered([box], { option: 0 }, opened(3))).sent).toEqual(['up up enter'])
  expect(await answered([opened()])).toMatchObject({ sent: ['shift+left'], end: 'opened' })
})

test('words are sent together, and confirmed once the screen has them', async () => {
  expect(await answered([opened(), opened(3, ['no y']), box], { words: ' no\ny ' })).toMatchObject({
    sent: ['shift+left', 'down down n o space y', 'enter'],
    end: 'taken',
  })
  const some = await answered([opened(), opened(3, ['no'])], { words: 'no y' })
  expect(some).toMatchObject({ sent: ['shift+left', 'down down n o space y'], end: 'stuck' })
})

test('the end of long words is enough only where Codex shows no more', async () => {
  const lines = Array.from({ length: 8 }, (_, i) => `line ${i}`)
  const long = { words: `before ${lines.join(' ')}` }
  expect((await answered([opened(), opened(3, lines), box], long)).end).toBe('taken')
  expect((await answered([opened(), opened(3, lines.slice(1)), box], long)).sent).toHaveLength(2)
})

test('no keys go to another question', async () => {
  const other = await answered([opened(1, ['Other'], 'Which size?')], { option: 1 })
  expect(other).toMatchObject({ sent: ['shift+left'], end: 'changed' })
})

test('a question that does not open is said to be stuck', async () => {
  expect(await answered([], { option: 1 })).toMatchObject({ sent: ['shift+left'], end: 'stuck' })
  const left = await answered([opened(), opened(2)], { option: 1 })
  expect(left).toMatchObject({ sent: ['shift+left', 'down enter'], end: 'stuck' })
})

test('a command asked leave for meanwhile is not given it, nor taken for the answer received', async () => {
  const typing = await answered([opened(), approval], { words: 'yes' })
  expect(typing).toMatchObject({ sent: ['shift+left', 'down down y e s'], end: 'changed' })
  expect(typing.now?.kind === 'menu' && typing.now.options[0]?.label).toBe('Yes, proceed (y)')
  expect((await answered([approval], { option: 1 })).sent).toEqual(['shift+left'])
  expect((await answered([opened(), opened(3, ['yes']), approval], { words: 'yes' })).end).toBe('unsure')
  expect((await answered([opened(), approval], { option: 1 })).end).toBe('unsure')
})
