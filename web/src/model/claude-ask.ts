// Claude Code's AskUserQuestion, answered from the chat: what it asks comes from its record (the
// call is written before its menu shows, its result once answered or declined); the screen only
// says which question is up, or the last page to submit them, and what is checked. Keys are
// digits, which pick an option whatever the cursor: a single choice moves on at once, a checkbox
// toggles in place; down, which stops on the unnumbered Next/Submit row, and enter there move a
// multiple choice on. See priv/terminal-prompt-screens-2026-12-09 for the screens these read.

import type { AskQuestion, ChatTurn } from './chat/types'
import type { TerminalPrompt, TerminalPromptMultiOption, TerminalPromptOption } from './terminal-prompt'

export type ClaudeAsk = { id: string; questions: AskQuestion[] }

/** The question the agent waits on: its last call, an AskUserQuestion with no result yet. */
export function openAsk(turns: readonly ChatTurn[] | undefined): ClaudeAsk | undefined {
  const tool = turns
    ?.at(-1)
    ?.items.filter(item => item.kind === 'tool')
    .at(-1)
  return tool?.kind === 'tool' && tool.name === 'AskUserQuestion' && !tool.done && tool.questions
    ? { id: tool.id, questions: tool.questions }
    : undefined
}

const RULE = /^[ \t]*─{8,}[ \t]*$/
/** An option row: the cursor, its number, the rest (a checkbox, then the label). */
const ROW = /^\s*(❯\s+)?(\d)\.\s+(.*?)\s*$/
const CHECKBOX = /^\[(.)\]\s*/
const CANCEL = /\besc to cancel\b/i
const SUBMIT = 'Submit answers'
const MAX_EXCERPT = 24

type Row = { number: number; cursor: boolean; text: string }

const trimEdges = (lines: string[]) => {
  const kept = lines.map(l => l.trimEnd())
  const first = kept.findIndex(l => l.trim())
  const last = kept.length - [...kept].reverse().findIndex(l => l.trim())
  return first < 0 ? [] : kept.slice(first, last)
}

/** What is below the screen's last rule: the dialog, under the conversation. */
const dialogOf = (screen: string) => {
  const lines = screen.replace(/\r\n?/g, '\n').split('\n')
  const top = lines.flatMap((l, i) => (RULE.test(l) ? [i] : [])).at(-1) ?? -1
  return trimEdges(lines.slice(top + 1))
}

/** Words alone: a long question is wrapped, each of its lines behind a bar. */
const squash = (text: string) => text.replace(/[│\s]/g, '')

/** Which question the lines above the options end with; the longest, where one ends another. */
function shownQuestion(head: string[], questions: readonly AskQuestion[]): number {
  const shown = squash(head.join(''))
  const words = questions.map(q => squash(q.question))
  return words.reduce(
    (best, w, i) => (w && shown.endsWith(w) && w.length > (words[best]?.length ?? 0) ? i : best),
    -1,
  )
}

/** The screen's menu as Claude Code shows the call's questions; else what is there, to answer in
 * the terminal. */
export function claudePrompt(screen: string, ask: ClaudeAsk): TerminalPrompt | undefined {
  const dialog = dialogOf(screen)
  if (!dialog.length) return undefined
  const canCancel = dialog.some(l => CANCEL.test(l))
  const rows = dialog.flatMap((l): Row[] => {
    const m = ROW.exec(l)
    return m ? [{ number: Number(m[2]), cursor: Boolean(m[1]), text: m[3] ?? '' }] : []
  })
  const firstRow = dialog.findIndex(l => ROW.test(l))
  const selected = (n: number) => rows.some(r => r.number === n && r.cursor)

  if (rows.some(r => r.number === 1 && r.text === SUBMIT)) {
    // The tabs, then what was answered, then Submit answers / Cancel.
    const body = dialog
      .slice(1, firstRow)
      .map(l => l.trim())
      .filter(Boolean)
      .join('\n')
    const options = rows.map(r => ({ number: r.number, label: r.text, selected: r.cursor }))
    return {
      kind: 'menu',
      heading: SUBMIT,
      body,
      options,
      selectedIndex: Math.max(
        0,
        options.findIndex(o => o.selected),
      ),
      canCancel,
      fingerprint: `claude\0${ask.id}\0review`,
    }
  }

  const index = firstRow < 0 ? -1 : shownQuestion(dialog.slice(0, firstRow), ask.questions)
  const question = ask.questions[index]
  if (!question) {
    const excerpt = dialog.slice(-MAX_EXCERPT).join('\n')
    return { kind: 'raw', excerpt, canCancel, fingerprint: `raw\0${excerpt}` }
  }

  const given = question.options.map(
    (o, i): TerminalPromptOption => ({
      number: i + 1,
      label: o.label,
      selected: selected(i + 1),
      ...(o.description ? { description: o.description } : {}),
    }),
  )
  // The row after the options takes words typed in the terminal, which then stand in its label.
  const otherRow = rows.find(r => r.number === given.length + 1)
  const other: TerminalPromptOption[] = otherRow
    ? [
        {
          number: otherRow.number,
          label: otherRow.text.replace(CHECKBOX, ''),
          selected: otherRow.cursor,
          writeIn: true,
        },
      ]
    : []
  const heading = question.header || undefined
  const base = {
    ...(heading ? { heading } : {}),
    body: question.question,
    canCancel,
  }

  if (!question.multiSelect) {
    const options = [...given, ...other]
    return {
      kind: 'menu',
      ...base,
      options,
      selectedIndex: Math.max(
        0,
        options.findIndex(o => o.selected),
      ),
      fingerprint: `claude\0${ask.id}\0q${index}`,
    }
  }

  const checkedOf = (n: number) => {
    const box = CHECKBOX.exec(rows.find(r => r.number === n)?.text ?? '')
    return box?.[1] !== undefined && box[1] !== ' '
  }
  const options: TerminalPromptMultiOption[] = [
    ...given.map(o => ({ ...o, checked: checkedOf(o.number) })),
    ...other,
  ]
  const checked = options.filter(o => o.checked).map(o => o.number)
  return {
    kind: 'multiselect',
    ...base,
    options,
    selectedIndex: Math.max(
      0,
      options.findIndex(o => o.selected),
    ),
    fingerprint: `claude\0${ask.id}\0q${index}\0${checked.join(',')}`,
  }
}

/** Picks option `n` of a single choice, or of the page that submits the answers. */
export const claudePickKeys = (n: number): string[] => [String(n)]

/** Toggles what is to change, then goes down to the Next/Submit row below the options and the
 * typed-in row. Down stops on that row, so going down once per row from wherever the cursor is
 * lands on it; enter there moves on, sent once `claudeOnNext` shows these keys done. */
export function claudeMultiKeys(
  options: readonly TerminalPromptMultiOption[],
  want: ReadonlySet<number>,
): string[] {
  const toggles = options
    .filter(o => o.checked !== undefined && o.checked !== want.has(o.number))
    .map(o => String(o.number))
  return [...toggles, ...Array<string>(options.length + 1).fill('down')]
}

const ON_NEXT = /^\s*❯\s+(Next|Submit)\s*$/

/** The cursor is on a multiple choice's Next/Submit row. */
export const claudeOnNext = (screen: string): boolean => dialogOf(screen).some(l => ON_NEXT.test(l))
