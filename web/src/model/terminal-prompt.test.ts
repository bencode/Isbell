import { describe, expect, it } from 'vitest'
import { answerKeySteps, multiSelectKeySteps, parseTerminalPrompt, writeInKeySteps } from './terminal-prompt'

describe('parseTerminalPrompt', () => {
  it('parses an agy Command permission prompt with wrapped multi-line options', () => {
    const screen = [
      '  然后你整理一下其他队员：长久没用的先退出来',
      '',
      '○ Thought for 3m 1s (Identified active foreground process...)',
      '● Explored 1 file (SKILL.md)',
      '● Ran 45 commands',
      '',
      'Command',
      '──────────────────────────────────────────────────────────────────────',
      '',
      'Reason: The command uses agent-send to message a pre-existing local agent (Gödel).',
      'Requesting permission for:',
      '  /Users/bencode/.agents/skills/isbell-tools/agent-send Gödel "hello"',
      '',
      'Run this command?',
      '> 1. Yes, run command',
      '  2. Yes, and always allow in this conversation for commands that start with',
      "  '/Users/bencode/.agents/skills/isbell-tools/agent-send'",
      "  3. Yes, and always allow for commands that start with '/Users/bencode/.agents/skills/isbell-",
      "tools/agent-send' (Persist to settings.json)",
      '  4. No, cancel',
      '',
      '  ↑/↓ Navigate · tab Amend · ctrl+g edit/expand command',
      '  esc to cancel                                          auto · Gemini 4 Neon · high',
    ].join('\n')

    const parsed = parseTerminalPrompt(screen)
    expect(parsed?.kind).toBe('menu')
    if (parsed?.kind !== 'menu') return
    expect(parsed.heading).toBe('Command')
    expect(parsed.body).toContain('Requesting permission for:')
    expect(parsed.body).toContain('Run this command?')
    expect(parsed.selectedIndex).toBe(0)
    expect(parsed.canCancel).toBe(true)
    expect(parsed.options).toEqual([
      { number: 1, label: 'Yes, run command', selected: true },
      {
        number: 2,
        label:
          "Yes, and always allow in this conversation for commands that start with '/Users/bencode/.agents/skills/isbell-tools/agent-send'",
        selected: false,
      },
      {
        number: 3,
        label:
          "Yes, and always allow for commands that start with '/Users/bencode/.agents/skills/isbell- tools/agent-send' (Persist to settings.json)",
        selected: false,
      },
      { number: 4, label: 'No, cancel', selected: false },
    ])
  })

  it('parses narrow-terminal agy footer where model status wraps below esc to cancel', () => {
    const screen = [
      'Run this command?',
      '> 1. Yes, run command',
      '  2. No, cancel',
      '',
      '  ↑/↓ Navigate · tab Amend',
      '  esc to cancel',
      '  auto · Gemini 4 Neon · high',
    ].join('\n')

    const parsed = parseTerminalPrompt(screen)
    expect(parsed?.kind).toBe('menu')
    if (parsed?.kind !== 'menu') return
    expect(parsed.canCancel).toBe(true)
    expect(parsed.options.map(o => o.label)).toEqual(['Yes, run command', 'No, cancel'])
  })

  it('parses Claude Code prompt with task panel below Esc to cancel', () => {
    const screen = [
      '──────────────────────────────────────────────────',
      'Bash command',
      '',
      '  rm -rf ./dist',
      '',
      'Do you want to proceed?',
      '  1. Yes',
      "❯ 2. Yes, and don't ask again for rm commands in /w/app",
      '  3. No, and tell Claude what to do differently',
      '',
      'Enter to select · ↑/↓ to navigate · Esc to cancel',
      '──────────────────────────────────────────────────',
      '  2 tasks (0 done, 2 open)',
      '  ◻ Fix tests',
    ].join('\n')

    const parsed = parseTerminalPrompt(screen)
    expect(parsed?.kind).toBe('menu')
    if (parsed?.kind !== 'menu') return
    expect(parsed.selectedIndex).toBe(1)
    expect(parsed.canCancel).toBe(true)
    expect(parsed.body).toContain('rm -rf ./dist')
    expect(parsed.options.map(o => [o.number, o.selected])).toEqual([
      [1, false],
      [2, true],
      [3, false],
    ])
  })

  it("parses Claude Code's plan approval in a named session, its name on the rule below", () => {
    const screen = [
      '─'.repeat(117),
      ' Ready to code?',
      '',
      ' Here is the plan:',
      '  # Fix the outline',
      '',
      '   Would you like to proceed?',
      '',
      '   ❯ 1. Yes, and use auto mode',
      '     2. Yes, manually approve edits',
      '     3. Tell Claude what to change',
      '',
      '   ctrl+g to edit in Vim · ~/.claude/plans/fix-outline.md · Esc to cancel',
      `${'─'.repeat(93)} ask-user-question-chat-answer ─`,
    ].join('\n')

    const parsed = parseTerminalPrompt(screen)
    expect(parsed).toMatchObject({ kind: 'menu', selectedIndex: 0, canCancel: true })
    if (parsed?.kind !== 'menu') return
    expect(parsed.options.map(o => o.label)).toEqual([
      'Yes, and use auto mode',
      'Yes, manually approve edits',
      'Tell Claude what to change',
    ])
  })

  // As Claude Code 2.1.341 asks, with the hint under the row for what to change.
  const claudePlan = (third: string, cursor: 1 | 3) =>
    [
      '─'.repeat(117),
      '   Would you like to proceed?',
      '',
      `   ${cursor === 1 ? '❯' : ' '} 1. Yes, and use auto mode`,
      '     2. Yes, manually approve edits',
      `   ${cursor === 3 ? '❯' : ' '} 3. ${third}`,
      '        shift+tab to approve with this feedback',
      '',
      '   ctrl+g to edit in Vim · ~/.claude/plans/ancient-wishing-eagle.md · esc to cancel',
    ].join('\n')

  it("takes Claude Code's row for what to change in its plan as one to type in, without the hint under it", () => {
    const parsed = parseTerminalPrompt(claudePlan('Tell Claude what to change', 1))
    if (parsed?.kind !== 'menu') throw new Error('not a menu')
    expect(parsed.options[2]).toEqual({
      number: 3,
      label: 'Tell Claude what to change',
      selected: false,
      writeIn: true,
    })
  })

  it('reads the words typed in that row, which take its label', () => {
    const parsed = parseTerminalPrompt(claudePlan('call it farewell.txt instead', 3))
    if (parsed?.kind !== 'menu') throw new Error('not a menu')
    expect(parsed.options[2]).toMatchObject({ writeIn: true, typed: 'call it farewell.txt instead' })
  })

  it("parses Codex's plan menu, each option apart from what it does, Esc going back", () => {
    const screen = [
      '  • If the file already exists, stop and report instead of overwriting.',
      '  Worked for 6s • 00:57',
      '  Implement this plan?',
      '› 1. Yes, implement this plan          Switch to Default and start coding',
      '  2. Yes, clear context and implement  Start a fresh thread (current context: 1% used)',
      '  3. No, stay in Plan mode             Continue planning with the model',
      '  enter select · esc back',
    ].join('\n')
    const parsed = parseTerminalPrompt(screen)
    expect(parsed).toMatchObject({ kind: 'menu', selectedIndex: 0, canCancel: true })
    if (parsed?.kind !== 'menu') return
    expect(parsed.options.map(({ label, description }) => [label, description])).toEqual([
      ['Yes, implement this plan', 'Switch to Default and start coding'],
      ['Yes, clear context and implement', 'Start a fresh thread (current context: 1% used)'],
      ['No, stay in Plan mode', 'Continue planning with the model'],
    ])
  })

  it('keeps the words typed in a free-text row whole, and a description wrapped in its column', () => {
    const typed = parseTerminalPrompt(claudePlan('call it  farewell.txt', 3))
    if (typed?.kind !== 'menu') throw new Error('not a menu')
    expect(typed.options[2]).toMatchObject({ label: 'call it farewell.txt', typed: 'call it farewell.txt' })
    expect(typed.options[2]?.description).toBeUndefined()

    const narrow = parseTerminalPrompt(
      [
        '  Implement this plan?',
        '› 1. Yes, implement this plan          Switch to Default and start coding',
        '  2. Yes, clear context and implement  Start a fresh thread (current context:',
        '                                       1% used)',
        '  enter select · esc back',
      ].join('\n'),
    )
    if (narrow?.kind !== 'menu') throw new Error('not a menu')
    expect(narrow.options[1]).toMatchObject({
      label: 'Yes, clear context and implement',
      description: 'Start a fresh thread (current context: 1% used)',
    })
  })

  it('finds no menu on an agent waiting at its input box', () => {
    const screen = [
      '⏺ Plan updated.',
      '─'.repeat(117),
      '❯ ',
      '─'.repeat(117),
      '  ⏸ plan mode on (shift+tab to cycle) · ← 1 agent',
    ].join('\n')
    expect(parseTerminalPrompt(screen)?.kind).not.toBe('menu')
  })

  it('parses Codex prompt and excludes prior bullet/spinner lines from body and fingerprint', () => {
    const makeScreen = (elapsed: string) =>
      [
        `• Working (${elapsed})`,
        '',
        'Would you like to run the following command?',
        '  git push origin main',
        '',
        '› 1. Yes, proceed (y)',
        "  2. Yes, and don't ask again for commands that start with `git push` (p)",
        '  3. No, and tell Codex what to do differently (esc)',
        '',
        'Press enter to confirm or esc to cancel',
      ].join('\n')

    const first = parseTerminalPrompt(makeScreen('12s'))
    const second = parseTerminalPrompt(makeScreen('15s'))
    expect(first?.kind).toBe('menu')
    if (first?.kind !== 'menu' || second?.kind !== 'menu') return
    expect(first.body).not.toContain('Working')
    expect(first.body).toContain('git push origin main')
    expect(first.fingerprint).toBe(second.fingerprint)
  })

  const long = Array.from({ length: 30 }, (_, i) => `echo step ${i + 1}`)
  const claude = (above: string[], below: string[]) =>
    [
      ...above,
      ...long.map(l => ` │ ${l}`),
      '╌'.repeat(100),
      '',
      ' Do you want to proceed?',
      ' ❯ 1. Yes',
      '   2. No',
      ...below,
      ' tab to amend · esc to cancel',
    ].join('\n')

  it('keeps the whole of a long command from Claude Code, and says nothing is above', () => {
    const above = ['⏺ On it.', '', '─'.repeat(100), ' Bash command', '╌'.repeat(100), ' │ cd /tmp/scratch']
    const parsed = parseTerminalPrompt(claude(above, ['']))
    expect(parsed?.kind === 'menu' && parsed.body.split('\n').slice(0, 4)).toEqual([
      ' Bash command',
      '╌'.repeat(100),
      ' │ cd /tmp/scratch',
      ' │ echo step 1',
    ])
    expect(parsed?.more).toBeUndefined()
  })

  it('tells a command Claude Code could not show whole, with all the screen has of it', () => {
    const parsed = parseTerminalPrompt(claude([' │ ──────────', ' │ * a point'], [' ↑ 11 more lines']))
    expect(parsed?.more).toBe(11)
    expect(parsed?.kind === 'menu' && parsed.body.split('\n')[0]).toBe(' │ ──────────')
    expect(parsed?.kind === 'menu' && parsed.options.map(o => o.label)).toEqual(['Yes', 'No'])
  })

  const codex = (command: string[]) =>
    [
      '• Running it.',
      '  as asked',
      '',
      '  Would you like to run the following command?',
      '',
      ...command.map(l => `  ${l}`),
      '',
      '› 1. Yes, proceed (y)',
      '  2. No, and tell Codex what to do differently (esc)',
      '',
      '  Press enter to confirm or esc to cancel',
    ].join('\n')

  it.each([
    ['long', long],
    ['with a row of hyphens', ['--------', 'EOF']],
    ['with a title in it', ['Would you like to run the following command?', 'EOF']],
  ])("keeps the whole of a command from Codex, from the dialog's title: %s", (_, rest) => {
    const parsed = parseTerminalPrompt(codex(["$ cd /tmp/scratch; cat <<'EOF'", ...rest]))
    expect(parsed?.kind === 'menu' && parsed.body.split('\n')).toEqual([
      '  Would you like to run the following command?',
      '',
      "  $ cd /tmp/scratch; cat <<'EOF'",
      ...rest.map(l => `  ${l}`),
    ])
    expect(parsed?.more).toBeUndefined()
  })

  const plan = (steps: string[]) =>
    [
      '▔'.repeat(100),
      '   Ready to code?',
      `  ${'╌'.repeat(96)}`,
      ...steps.map(l => `   ${l}`),
      `  ${'╌'.repeat(96)}`,
      `  ${'─'.repeat(96)}`,
      '   Would you like to proceed?',
      '',
      '   ❯ 1. Yes, and use auto mode',
      '     2. Yes, manually approve edits',
      '',
      '   ctrl+g to edit in Vim · esc to cancel',
    ].join('\n')

  it.each([
    ["Claude Code's command", (dir: string) => claude(['─'.repeat(100), ` │ cd ${dir}`], [''])],
    ["Codex's command", (dir: string) => codex([`$ cd ${dir}`, ...long])],
    [
      'a command with a line as over a plan',
      (dir: string) => codex([`$ cd ${dir}`, '▔'.repeat(20), ...long]),
    ],
    ["Claude Code's plan", (dir: string) => plan([`1. Clear ${dir}`, '2. Build', '3. Test', '4. Commit'])],
    ['how much is above', (dir: string) => claude([], [` ↑ ${dir.length} more lines`])],
  ])('tells two requests apart by any line on the screen: %s', (_, screen) => {
    const [one, again, other] = ['/tmp/scratch', '/tmp/scratch', '/Users/me/work'].map(
      dir => parseTerminalPrompt(screen(dir))?.fingerprint,
    )
    expect(one).toBe(again)
    expect(one).not.toBe(other)
  })

  // What Claude Code writes in a session no one watches, the time counted down each second.
  const counted = (notice: string[], command = 'make clean') =>
    [
      '─'.repeat(80),
      ' Bash command',
      ` │ ${command}`,
      '╌'.repeat(80),
      '',
      ' │ Dangerous operation: use a literal path',
      ...notice,
      '',
      '',
      ' Do you want to proceed?',
      ' ❯ 1. Yes',
      '   2. No',
      '',
      ' tab to amend · ctrl+x r to report unwanted prompt · esc to cancel',
    ].join('\n')
  const wide = (left: string) => [
    ` ⚠ Claude Code will automatically block this request in ${left}, to avoid holding up an`,
    ' unattended session',
  ]
  const narrow = (left: string) => [
    ' ⚠ Claude Code will automatically',
    ' block this request in',
    ` ${left}, to avoid holding up an`,
    ' unattended session',
  ]

  it.each([
    ['on one line', wide('0:46'), wide('0:44')],
    ['wrapped', narrow('1:00'), narrow('0:59')],
    [
      'wrapped anew as the time gets shorter',
      [
        ' ⚠ Claude Code will automatically block this request in',
        ' 10:00, to avoid holding up an unattended session',
      ],
      [
        ' ⚠ Claude Code will automatically block this request in 9:59,',
        ' to avoid holding up an unattended session',
      ],
    ],
  ])('a request is the same one while its time runs down, which it still shows: %s', (_, before, after) => {
    const [one, two] = [before, after].map(notice => parseTerminalPrompt(counted(notice)))
    expect(one?.kind === 'menu' && one.body).toContain(before.join('\n'))
    expect(two?.kind === 'menu' && two.body).toContain(after.join('\n'))
    expect(two?.fingerprint).toBe(one?.fingerprint)
  })

  it.each([
    ['another command', counted(wide('0:44'), 'make install')],
    ['a time in the command', counted(wide('0:46'), 'sleep 0:44')],
    ['no time any more', counted([])],
    ['the cursor elsewhere', counted(wide('0:44')).replace(' ❯ 1. Yes\n   2.', '   1. Yes\n ❯ 2.')],
  ])('a request whose time runs down is another with %s', (_, screen) => {
    const shown = parseTerminalPrompt(
      counted(wide('0:46'), screen.includes('sleep') ? 'sleep 0:46' : undefined),
    )
    expect(parseTerminalPrompt(screen)?.fingerprint).not.toBe(shown?.fingerprint)
  })

  it('takes the last lines only, below a box drawn in the conversation', () => {
    const screen = [`╭${'─'.repeat(40)}╮`, ...long, '', 'Which one?', '› 1. Red', '  2. Green'].join('\n')
    const parsed = parseTerminalPrompt(screen)
    expect(parsed?.kind === 'menu' && parsed.body.split('\n')).toHaveLength(18)
  })

  it('parses agy multi-select ask_question with checkboxes and Write-in row', () => {
    const screen = [
      'Question 2/2: 这次想重点验证哪些 UI 行为?',
      '',
      '> 1. [ ] (Recommended) 选项样式与间距',
      '  2. [x] 多选勾选交互',
      '  3. [ ] 自定义输入 (Other) 功能',
      '  4. [ ] 提交按钮与回传结果',
      '  5. Write-in...',
      '',
      '  ↑/↓ Navigate · space Toggle · enter Submit · esc Skip',
    ].join('\n')

    const parsed = parseTerminalPrompt(screen)
    expect(parsed?.kind).toBe('multiselect')
    if (parsed?.kind !== 'multiselect') return
    expect(parsed.body).toBe('Question 2/2: 这次想重点验证哪些 UI 行为?')
    expect(parsed.selectedIndex).toBe(0)
    expect(parsed.canCancel).toBe(true)
    expect(parsed.options).toEqual([
      { number: 1, label: '(Recommended) 选项样式与间距', selected: true, checked: false },
      { number: 2, label: '多选勾选交互', selected: false, checked: true },
      { number: 3, label: '自定义输入 (Other) 功能', selected: false, checked: false },
      { number: 4, label: '提交按钮与回传结果', selected: false, checked: false },
      { number: 5, label: 'Write-in...', selected: false },
    ])
  })

  it('degrades space-toggle footer without checkboxes to raw excerpt', () => {
    const screen = [
      'Select items:',
      '> 1. Alpha',
      '  2. Beta',
      '',
      '↑/↓ Navigate · space to toggle · enter Confirm · esc to cancel',
    ].join('\n')

    expect(parseTerminalPrompt(screen)?.kind).toBe('raw')
  })

  it('degrades numbered lists without a single cursor marker to raw excerpt', () => {
    const screen = ['Here are the steps:', '1. Build the package', '2. Run tests', '3. Deploy'].join('\n')
    expect(parseTerminalPrompt(screen)?.kind).toBe('raw')
  })

  it('degrades non-sequential numbering or trailing prose blocks to raw excerpt', () => {
    const nonSeq = ['> 1. First', '  3. Third'].join('\n')
    expect(parseTerminalPrompt(nonSeq)?.kind).toBe('raw')

    const trailingProse = [
      '> 1. First',
      '  2. Second',
      '',
      'Some unrelated output line 1',
      'Some unrelated output line 2',
    ].join('\n')
    expect(parseTerminalPrompt(trailingProse)?.kind).toBe('raw')
  })

  it('returns undefined for empty or whitespace-only screens', () => {
    expect(parseTerminalPrompt('')).toBeUndefined()
    expect(parseTerminalPrompt('   \n\n  ')).toBeUndefined()
  })
})

describe("Codex's questions while it works on", () => {
  const rule = '─'.repeat(45)
  // From Codex 0.180.0, 45 columns wide.
  const closed = (asked: string[], waiting: string, draft = 'Ask Codex to do anything') =>
    [
      '› Set it up',
      '',
      '',
      ...asked,
      '',
      '• Working (6s • esc to interrupt)',
      '',
      '• Queued follow-up inputs',
      `  ? ${waiting}`,
      '    ⇧← to answer',
      '',
      rule,
      draft.startsWith('!') ? `! ${draft.slice(1)}` : `› ${draft}`,
      rule,
      '  GPT-6.3 Astra default · ~/work/app',
      '  ← for agents · ? for shortcuts',
    ].join('\n')
  const opened = (asked: string[], hint = ['  enter submit   ⌃] skip   ⇧→ main prompt']) =>
    [
      '• Working (10s • esc to interrupt)',
      '',
      '• Queued follow-up inputs',
      '',
      '',
      ...asked,
      '',
      ...hint,
    ].join('\n')
  const color = ['? Which color?', '', '  • Red', '  • Green']
  const three = [
    ...color,
    '',
    '? What should it be called?',
    '',
    '? Which size?',
    '',
    '  • Small',
    '  • Large',
  ]
  const menu = (screen: string) => {
    const parsed = parseTerminalPrompt(screen)
    if (parsed?.kind !== 'menu') throw new Error(`${parsed?.kind}`)
    return parsed
  }

  it('reads the one waiting and its options, whatever is typed in the input box', () => {
    const parsed = menu(closed(color, '1 question'))
    expect(parsed).toMatchObject({ closed: true, body: 'Which color?', selectedIndex: 0, canCancel: false })
    expect(parsed.options.map(o => o.writeIn ?? o.label)).toEqual(['Red', 'Green', true])
    expect(menu(closed(color, '1 question · 12s', '/half a draft'))).toEqual(parsed)
    expect(menu(closed(color, '1 question', '!ls'))).toEqual(parsed)
  })

  it('is the same question once open, wrapped another way, the cursor elsewhere or words typed', () => {
    const long = closed(
      ['? Which of the two colors do you', '  want?', '', '  • Dark', '    red', '  • Green'],
      '1 question',
    )
    const open = [
      '  Which of the two',
      '  colors do you want?',
      '',
      '    1. Dark red',
      '  › 2. Green',
      '    3. Other',
    ]
    expect(menu(opened(open))).toMatchObject({ closed: false, selectedIndex: 1 })
    expect(menu(opened(open)).fingerprint).toBe(menu(long).fingerprint)
    const typed = menu(
      opened([...open.slice(0, 3), '    1. Dark red', '    2. Green', '  › 3. /teal, or', '       blue']),
    )
    expect(typed.options[2]).toMatchObject({ writeIn: true, typed: '/teal, or blue' })
    expect(typed.fingerprint).toBe(menu(long).fingerprint)
  })

  it('tells the options where a word longer than the line starts the next one', () => {
    const word = 'a'.repeat(38)
    const parsed = menu(
      opened(['  Which color?', '', '  › 1.', `       ${word}`, '    2.', `       ${word}`]),
    )
    expect(parsed.options.map(o => o.typed ?? o.label)).toEqual([word, word])
    const waiting = menu(closed(['?', `  ${word}`, '', '  •', `    ${word}`, '  • Green'], '1 question'))
    expect(waiting.body).toBe(word)
    expect(waiting.options.map(o => o.label).slice(0, 2)).toEqual([word, 'Green'])
  })

  it('takes the first of several, the keys of which wrap', () => {
    const first = menu(closed(three, '3 questions'))
    const open = menu(
      opened(
        ['  1 of 3', '  Which color?', '', '  › 1. Red', '    2. Green', '    3. Other'],
        ['  enter submit   ⌃] skip   ⇧→ main prompt', '  ⇧← next question'],
      ),
    )
    expect(first.body).toBe('Which color?')
    expect(open.fingerprint).toBe(first.fingerprint)
  })

  it('takes words alone where there are no options', () => {
    const asked = ['  1 of 2', '', '  What should it be called?', '']
    const empty = menu(opened([...asked, '  Type your answer']))
    expect(empty.options).toEqual([{ number: 1, label: 'Type your answer', selected: true, writeIn: true }])
    const typed = menu(opened([...asked, '  ? Phoenix']))
    expect(typed.options[0]?.typed).toBe('? Phoenix')
    expect(typed.fingerprint).toBe(empty.fingerprint)
    expect(menu(closed(['? What should it be called?'], '1 question')).options).toHaveLength(1)
  })

  it("is none where another agent's dialog follows the same lines in what it said", () => {
    const rows = [' Bash command', '   make', ' Do you want to proceed?', ' ❯ 1. Yes', '   2. No']
    const said = [
      '⏺ Codex shows:',
      '  ? 1 question',
      '    ⇧← to answer',
      '',
      rule,
      ...rows,
      '',
      ' Esc to cancel',
    ]
    expect(menu(said.join('\n'))).toMatchObject({ options: [{ label: 'Yes' }, { label: 'No' }] })
    expect(menu(said.join('\n')).closed).toBeUndefined()
  })

  it('is only to be opened where the screen has not as many questions as wait', () => {
    for (const asked of [three, color, []]) {
      const parsed = parseTerminalPrompt(closed(asked, '2 questions'))
      expect(parsed).toMatchObject({ kind: 'raw', closed: true, canCancel: false })
    }
  })

  it('gives no options where not all of them show, or are more than 9', () => {
    const some = opened(
      ['  Which plan?', '', '  › 1. Plan A', '    2. Plan B'],
      ['  enter submit   ⌃] skip   option 1/4', '  ⇧→ main prompt'],
    )
    const months = Array.from({ length: 9 }, (_, i) => `Month ${i + 1}`)
    const rows = [...months, 'Other'].map((m, i) => `  ${i ? ' ' : '›'} ${i + 1}. ${m}`)
    expect(parseTerminalPrompt(some)).toMatchObject({ kind: 'raw', closed: false })
    expect(parseTerminalPrompt(opened(['  Which month?', '', ...rows]))).toMatchObject({ kind: 'raw' })
    const waiting = closed(['? Which month?', '', ...months.map(m => `  • ${m}`)], '1 question')
    expect(parseTerminalPrompt(waiting)).toMatchObject({ kind: 'raw', closed: true })
  })

  it('leaves key hints wrapped in a narrow terminal out of the last option', () => {
    const parsed = parseTerminalPrompt(
      [
        '  Question 1/1 (1 unanswered)',
        '  Which color?',
        '',
        '  › 1. Red                Choose red.',
        '    2. None of the above  Optionally, add',
        '                          details in notes',
        '                          (tab)',
        '',
        '  tab to add notes | enter to submit answer |',
        '  esc to interrupt',
      ].join('\n'),
    )
    expect(parsed?.kind === 'menu' && parsed.options.map(o => o.label)).toEqual(['Red', 'None of the above'])
  })
})

describe('answerKeySteps', () => {
  it('computes relative navigation keys followed by enter', () => {
    expect(answerKeySteps(0, 0)).toEqual(['enter'])
    expect(answerKeySteps(0, 2)).toEqual(['down', 'down', 'enter'])
    expect(answerKeySteps(2, 0)).toEqual(['up', 'up', 'enter'])
    expect(answerKeySteps(1, 2)).toEqual(['down', 'enter'])
  })
})

describe('multiSelectKeySteps', () => {
  const options = [
    { number: 1, label: 'A', selected: true, checked: false },
    { number: 2, label: 'B', selected: false, checked: true },
    { number: 3, label: 'C', selected: false, checked: false },
    { number: 4, label: 'Write-in...', selected: false },
  ]

  it('toggles only changed checkboxes and confirms with enter', () => {
    // Check 1 and 3, keep 2 checked
    expect(multiSelectKeySteps(0, options, new Set([1, 2, 3]))).toEqual([
      'space',
      'down',
      'down',
      'space',
      'enter',
    ])
    // Uncheck 2, check 1
    expect(multiSelectKeySteps(0, options, new Set([1]))).toEqual(['space', 'down', 'space', 'enter'])
  })

  it('moves off a Write-in row onto a checkbox row before pressing enter', () => {
    expect(multiSelectKeySteps(3, options, new Set([2]))).toEqual(['up', 'up', 'up', 'enter'])
  })
})

describe('writeInKeySteps', () => {
  it('moves to the row, clears what is typed there, types the words and sends them', () => {
    expect(writeInKeySteps(0, 2, ' call  it\nbye ', false)).toEqual([
      'down',
      'down',
      'c',
      'a',
      'l',
      'l',
      'space',
      'i',
      't',
      'space',
      'b',
      'y',
      'e',
      'enter',
    ])
    expect(writeInKeySteps(2, 2, 'ok', true)).toEqual(['ctrl+u', 'o', 'k', 'enter'])
  })
})
