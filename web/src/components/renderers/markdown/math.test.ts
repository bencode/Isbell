import { expect, test } from 'vitest'
import { chatMath, mayHaveChatMath, normalizeMath } from './math'

test('LaTeX delimiters and one-line $$ become what remark-math reads, code untouched', () => {
  expect(normalizeMath('Area \\(\\pi r^2\\).')).toBe('Area $\\pi r^2$.')
  expect(normalizeMath('So \\[a^2 + b^2\\] holds')).toBe('So \n\n$$\na^2 + b^2\n$$\n\n holds')
  expect(normalizeMath('Inline $$x$$ here')).toBe('Inline \n\n$$\nx\n$$\n\n here')
  const code = 'Match `\\(\\d+\\)` and\n```\n$$x$$ \\[y\\]\n```'
  expect(normalizeMath(code)).toBe(code)
})

test('a chat has its formulas in $$: in a line, or as a block of the list item or quote they are in', () => {
  for (const [text, read] of [
    ['设$x^2$为 \\(\\pi\n r\\)。', '设$$x^2$$为 $$\\pi r$$。'],
    ['$$\na\n= b\n$$', '$$\na\n= b\n$$\n\n'],
    ['So \\[a\\] holds', 'So \n\n$$\na\n$$\n\n holds'],
    ['1. one $$a$$\n2. two', '1. one \n\n   $$\n   a\n   $$\n\n   \n2. two'],
    ['> so $$a\n> = b$$', '> so \n> \n> $$\n> a\n> = b\n> $$\n> \n> '],
    ['| $x$ | $$y$$ | \\[z\\] |', '| $$x$$ | $$y$$ | $$z$$ |'],
    ['a | $$y$$', 'a | $$y$$'],
    ['## The \\[x\\] law', '## The $$x$$ law'],
    ['**So $$x$$**', '**So $$x$$**'],
    ['**公式：**$$x$$', '**公式：**\n\n$$\nx\n$$\n\n'],
  ] as const) {
    expect(mayHaveChatMath(text)).toBe(true)
    expect(chatMath(text)).toBe(read)
  }
  expect(mayHaveChatMath('```math\nx\n```')).toBe(true)
})

test('what only looks like a formula in a chat stays as written, and so does code', () => {
  for (const text of [
    '$HOME/a:$PATH and $' + '{workerId}:$ and $5-$10, or $5 and $10',
    'a $ b $ c, US$5$, \\$x$, $a\nb$',
    'half \\(x + and \\[y',
    '\\(a\n\nb\\)',
    `$${'x'.repeat(201)}$`,
    '花了 $5，用 `$` 表示',
  ]) {
    expect(mayHaveChatMath(text)).toBe(false)
    expect(chatMath(text)).toBe(text)
  }
  for (const code of [
    '`$x$` ``a ` $x$``',
    '```sh\necho $$ $x$ \\(y\\)\n```',
    '~~~\n$x$\n~~~',
    '```\nnever closed $x$',
    '```js\nconst a = "```"; f($x$)\n```',
    '```md\n```js\n$x$\n```',
    '`a\n$x$ b`',
    '[a](https://x.com/$id$) https://x.com/$id$/y',
  ])
    expect(chatMath(code)).toBe(code)
  // Else remark-math takes all that follows into a formula.
  expect(chatMath('half\n\n$$\nx\n\nand $a$')).toBe('half\n\n\\$\\$\nx\n\nand $$a$$')
})
