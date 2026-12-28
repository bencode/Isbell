// Pure parser for blocked agent terminal prompts (agy, claude, codex, pi) read via
// `agent.read(source: "visible", format: "text")` and relative arrow-key dispatch sequences for
// `agent.send_keys`. Supports single-select numbered menus, checkbox multi-select numbered menus,
// and safe degradation to `raw` for any non-standard interaction.

export type TerminalPromptOption = {
  /** 1-based option number rendered in the TUI (1..9). */
  number: number
  /** Option text with wrapped continuation lines joined by spaces. */
  label: string
  /** True for the single option currently highlighted by the TUI cursor. */
  selected: boolean
  /** Shown under the label, where the agent tells it apart (Claude Code's AskUserQuestion). */
  description?: string
  /** A menu's free-text row, whose words are typed into it (Claude Code's AskUserQuestion, and
   * what to change in its plan). */
  writeIn?: boolean
  /** The words in the free-text row, where some are typed. */
  typed?: string
  /** Only the end of those words shows: Codex keeps to `CODEX_WORD_ROWS`. */
  typedEnd?: boolean
}

export type TerminalPromptMultiOption = TerminalPromptOption & {
  /** Checkbox state for toggleable options; undefined for non-checkbox rows (e.g. "Write-in..."). */
  checked?: boolean
}

/** `more`: how many lines of it are above the screen, where the agent says so (Claude Code).
 * `closed`: on a question Codex asks while it works on, whether it is still to be opened, by
 * `CODEX_OPEN`, before it takes keys; its fingerprint is the same closed and open. A closed one whose
 * options the screen does not show whole is `raw`. */
export type TerminalPrompt = { more?: number; closed?: boolean } & (
  | {
      kind: 'menu'
      /** Optional short dialog heading above the top horizontal rule (e.g. "Command"). */
      heading?: string
      /** Context lines above the options (reason, command, question). */
      body: string
      options: TerminalPromptOption[]
      /** 0-based index in `options` where `options[selectedIndex].selected === true`. */
      selectedIndex: number
      /** True when footer chrome or an option advertises Esc cancel/skip. */
      canCancel: boolean
      /** The question before can be gone back to (Claude Code's AskUserQuestion). */
      canGoBack?: boolean
      /** Stable content fingerprint for stale-click guard and post-send change detection. */
      fingerprint: string
    }
  | {
      kind: 'multiselect'
      heading?: string
      body: string
      options: TerminalPromptMultiOption[]
      selectedIndex: number
      canCancel: boolean
      canGoBack?: boolean
      fingerprint: string
    }
  | {
      kind: 'raw'
      /** Trimmed bottom visible-screen excerpt (capped to 24 lines). */
      excerpt: string
      /** Codex's input box is there: nothing is asked in its place. */
      box?: boolean
      canCancel: boolean
      fingerprint: string
    }
)

const MAX_FOOTER_SCAN = 6
const MAX_FOOTER_LINES = 4
/** Of what is above a menu, where nothing says where the dialog begins. */
const MAX_BODY_LINES = 18
const MAX_RAW_LINES = 24
const MAX_HEADING_LEN = 40
const MAX_OPTIONS = 9

const HR_LINE = /^[ \t]*[─━═-]{8,}[ \t]*$/
/** A rule with a label in it, as Claude Code draws a named session's name on its prompt box. */
const NAMED_RULE = /^[ \t]*[─━═]{8,}[ \t]+\S.*[─━═][ \t]*$/
const BOX_BOTTOM = /^[ \t]*[└╰][─━═]+[┘╯][ \t]*$/
const BOX_TOP = /^[ \t]*[┌╭][─━═]+[┐╮][ \t]*$/
/** A rule an agent draws over its dialog; a row of hyphens may be the command's own. */
const DIALOG_RULE = /^[ \t]*[─━═]{8,}[ \t]*$/
/** What Claude Code draws over the plan it asks to approve, which a rule parts from the question:
 * from the first column, where no command is. */
const PLAN_TOP = /^▔{8,}[ \t]*$/
/** Codex's titles for what it asks leave to do: its dialog begins there, without a rule. */
const CODEX_TITLE =
  /^\s*(?:Would you like to (?:run the following command\?|make the following edits\?|grant these permissions\?|send input to (?:the existing )?terminal\b.*)|Do you want to approve network access to .+)\s*$/
/** Claude Code's line under a dialog taller than the screen. */
const MORE_ABOVE = /^\s*↑ (\d+) more lines?\s*$/
const OPTION_START = /^([ \t]*)(?:([>❯›▸])[ \t]+)?([1-9])\.[ \t]+(.+?)[ \t]*$/
const CHECKBOX_PREFIX = /^(\[[ xX✓✔]\]|[☐☑◻◼])\s+(.+)$/
const CHECKED_MARK = /[xX✓✔☑◼]/
const BULLET_OR_MARKER = /^[•⏺○●>❯›▸*·✢✳✶✻✽]/

const FOOTER_HINT =
  /(?:esc\s+(?:to\s+)?(?:cancel|skip|close)|↑\/↓|↑↓|(?:arrow\s+keys|arrows)\s+to\s+navigate|enter\s+(?:to\s+)?(?:confirm|select|continue|submit)|space\s+(?:to\s+)?(?:toggle|select)|tab\s+(?:to\s+)?amend|ctrl\+[a-z]\s+(?:edit|to\s+explain|to\s+toggle)|\?\s+for\s+shortcuts|\bf\s+full\s+diff\b)/i
const CANCEL_HINT = /(?:\besc\s+(?:to\s+)?(?:cancel|skip|back)\b|\(esc\))/i
/** A key hint under an option, as Claude Code's `shift+tab to approve with this feedback`. */
const KEY_HINT = /^(?:shift\+tab|tab|ctrl\+\S+|esc|enter)\s+to\s/i
/** Claude Code's row for what to change in its plan: its words, once typed, take its place, but the
 * hint under it stays. */
const WRITE_IN = /^Tell Claude what to change$/
const WRITE_IN_HINT = /\bwith this feedback\b/i
/** A label and, after a gap, what it does, as Codex sets them side by side. */
const COLUMNS = /^(\S.*?)[ \t]{2,}(\S.*)$/
const MULTI_SELECT_HINT = /\bspace\s+(?:to\s+)?(?:toggle|select)\b/i
const STATUS_TRAILING_LINE =
  /(?:^\s*\d+\s+tasks?\s+\(|^\s*[◻◼✔]\s+\S|^\s*…\s+\+\d+\s+pending\s*$|·\s*(?:low|medium|high|max|auto)\s*$)/i

/** What Claude Code says over the options in a session no one watches, wrapped anywhere: its time runs
 * down each second. */
const COUNTDOWN =
  /^[ \t]*⚠\S?\s+Claude\s+Code\s+will\s+automatically\s+block\s+this\s+request\s+in\s+\d+(?::\d\d)+,\s+to\s+avoid\s+holding\s+up\s+an\s+unattended\s+session\b/m

/** What is asked, the same while the time left to answer it runs down. */
const timeless = (asked: string) => asked.replace(COUNTDOWN, '⚠')

/** The key that opens the question Codex asks while it works on. */
export const CODEX_OPEN = 'shift+left'
/** Over Codex's input box while its questions wait, with the key for them on the next line. */
const CODEX_ASKED = /^\s*\? (\d+) questions?(?: · \d+s)?\s*$/
const CODEX_OPEN_HINT = /^\s*⇧← to answer\s*$/
/** Under an open question; `option 1/4` in it where not all the options fit. */
const CODEX_OPENED_HINT = /^enter submit\s+⌃\] skip\b/
const CODEX_QUEUE = /^• Queued follow-up inputs\s*$/
/** A question, and an option of it, as the conversation has them; a long word starts the next line. */
const CODEX_ASKS = /^\?(?= |$)/
const CODEX_CHOICE = /^ {2}•(?= |$)/
/** One of the options once open, from this column on: what wraps goes further in. */
const CODEX_OPTION = /^ {2}([› ]) (\d+)\.(?: (.*))?$/
const CODEX_NO_ANSWER = 'Type your answer'
const CODEX_WORD_ROWS = 8
/** The first line of a paragraph of key hints. */
const HINT_START = /^(?:press\s+)?(?:enter|tab|esc|space|[⌃⌥⇧←→↑↓]\S*)\s/i

function trimTrailingBlank(lines: string[]): string[] {
  let end = lines.length
  while (end > 0 && !lines[end - 1]?.trim()) end -= 1
  return lines.slice(0, end)
}

function trimEdgeBlank(lines: string[]): string[] {
  let start = 0
  while (start < lines.length && !lines[start]?.trim()) start += 1
  let end = lines.length
  while (end > start && !lines[end - 1]?.trim()) end -= 1
  return lines.slice(start, end)
}

function isFooterChrome(line: string): boolean {
  const trimmed = line.trim()
  return BOX_BOTTOM.test(line) || HR_LINE.test(line) || NAMED_RULE.test(line) || FOOTER_HINT.test(trimmed)
}

/** Strips bottom TUI key-hint chrome (including wrapped model status or Claude task panels below
 * the footer hint) and extracts footer capability flags. */
function stripFooter(lines: string[]): {
  content: string[]
  canCancel: boolean
  hasMultiSelectHint: boolean
  more?: number
} {
  let end = lines.length
  let more: number | undefined
  let canCancel = false
  let hasMultiSelectHint = false

  // Find the last footer-hint line within the bottom window so wrapped status lines or task panels
  // beneath `esc to cancel` do not block footer stripping.
  let hintIdx = -1
  let seenNonEmpty = 0
  for (let i = end - 1; i >= 0 && seenNonEmpty < MAX_FOOTER_SCAN; i -= 1) {
    const line = lines[i] ?? ''
    const trimmed = line.trim()
    if (!trimmed) continue
    seenNonEmpty += 1
    if (FOOTER_HINT.test(trimmed)) {
      const below = lines.slice(i + 1, end).filter(l => l.trim().length > 0)
      const belowAllChrome = below.every(l => isFooterChrome(l) || STATUS_TRAILING_LINE.test(l.trim()))
      if (belowAllChrome) {
        hintIdx = i
        break
      }
    }
  }

  if (hintIdx >= 0) {
    for (let i = hintIdx; i < end; i += 1) {
      const trimmed = (lines[i] ?? '').trim()
      if (CANCEL_HINT.test(trimmed)) canCancel = true
      if (MULTI_SELECT_HINT.test(trimmed)) hasMultiSelectHint = true
    }
    end = hintIdx
  }

  let stripped = 0
  while (end > 0 && stripped < MAX_FOOTER_LINES) {
    const line = lines[end - 1] ?? ''
    const trimmed = line.trim()
    if (!trimmed) {
      end -= 1
      continue
    }
    const above = MORE_ABOVE.exec(line)
    if (above) {
      more = Number(above[1])
      end -= 1
      continue
    }
    if (isFooterChrome(line)) {
      if (CANCEL_HINT.test(trimmed)) canCancel = true
      if (MULTI_SELECT_HINT.test(trimmed)) hasMultiSelectHint = true
      end -= 1
      stripped += 1
      continue
    }
    break
  }

  return {
    content: trimTrailingBlank(lines.slice(0, end)),
    canCancel,
    hasMultiSelectHint,
    ...(more ? { more } : {}),
  }
}

/** Extracts an optional dialog heading and context body above `menuStart`. `cut`: the dialog begins
 * above the screen. */
function extractContext(
  lines: string[],
  menuStart: number,
  cut: boolean,
): { heading?: string; body: string } {
  // The first title: another may be in the command itself.
  const title = lines.findIndex((l, i) => i < menuStart && CODEX_TITLE.test(l))
  if (cut || title >= 0) {
    return { body: trimEdgeBlank(lines.slice(cut ? 0 : title, menuStart)).join('\n') }
  }

  let hrIdx = -1
  for (let i = menuStart - 1; i >= 0; i -= 1) {
    const line = lines[i] ?? ''
    if (DIALOG_RULE.test(line) || BOX_TOP.test(line)) {
      hrIdx = i
      break
    }
  }

  if (hrIdx >= 0) {
    const bodyLines = trimEdgeBlank(lines.slice(hrIdx + 1, menuStart))
    let heading: string | undefined
    for (let i = hrIdx - 1; i >= Math.max(0, hrIdx - 2); i -= 1) {
      const candidate = (lines[i] ?? '').trim()
      if (!candidate) continue
      if (
        candidate.length <= MAX_HEADING_LEN &&
        !HR_LINE.test(candidate) &&
        !BULLET_OR_MARKER.test(candidate)
      ) {
        heading = candidate
      }
      break
    }
    // A box may be one drawn in the conversation, as Codex's at its start, not the dialog's.
    const shown = BOX_TOP.test(lines[hrIdx] ?? '') ? bodyLines.slice(-MAX_BODY_LINES) : bodyLines
    return {
      ...(heading ? { heading } : {}),
      body: shown.join('\n'),
    }
  }

  // Without a divider, stop above prior chat/spinner activity markers so elapsed timers or old
  // turns are not pulled into the prompt body or fingerprint.
  let start = Math.max(0, menuStart - MAX_BODY_LINES)
  for (let i = menuStart - 1; i >= start; i -= 1) {
    const trimmed = (lines[i] ?? '').trim()
    if (trimmed && BULLET_OR_MARKER.test(trimmed)) {
      start = i + 1
      break
    }
  }
  const bodyLines = trimEdgeBlank(lines.slice(start, menuStart))
  return { body: bodyLines.join('\n') }
}

/** Extracts a clean trimmed excerpt for `raw` fallback mode. */
function buildRawExcerpt(lines: string[]): string {
  let hrIdx = -1
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const line = lines[i] ?? ''
    if (HR_LINE.test(line) || BOX_TOP.test(line)) {
      hrIdx = i
      break
    }
  }
  const region = hrIdx >= 0 ? trimEdgeBlank(lines.slice(hrIdx + 1)) : trimEdgeBlank(lines)
  const chosen = region.length > 0 ? region : trimEdgeBlank(lines)
  return chosen.slice(-MAX_RAW_LINES).join('\n')
}

type OptionHit = {
  lineIndex: number
  number: number
  selected: boolean
  firstLine: string
}

const lastIndex = (lines: string[], is: (line: string) => boolean) => lines.map(is).lastIndexOf(true)

const joined = (lines: string[]) => lines.join(' ').replace(/\s+/g, ' ').trim()

/** Codex's question, its last option the one taking words. Lines wrap apart when it is closed and
 * open, so spaces do not tell it from another. */
function codexMenu(
  closed: boolean,
  waiting: number,
  question: string[],
  options: TerminalPromptOption[],
): TerminalPrompt {
  const body = trimEdgeBlank(question).join('\n')
  const asked = [body, ...options.filter(o => !o.writeIn).map(o => o.label)]
  return {
    kind: 'menu',
    closed,
    body,
    options,
    selectedIndex: options.findIndex(o => o.selected),
    canCancel: false,
    fingerprint: `codex\0${waiting}\0${asked.map(l => l.replace(/\s+/g, '')).join('\0')}`,
  }
}

/** Whether the first thing in `lines` is Codex's input box, its mark `!` while a command is typed. */
function codexBox(lines: string[]): boolean {
  const at = lines.findIndex(l => l.trim())
  return DIALOG_RULE.test(lines[at] ?? '') && /^[›!](?: |$)/.test(lines[at + 1] ?? '')
}

/** Codex's questions not opened yet: the first, from the conversation, where all of them show. */
function codexClosed(lines: string[]): TerminalPrompt | undefined {
  const at = lastIndex(lines, l => CODEX_ASKED.test(l))
  if (at < 0 || !CODEX_OPEN_HINT.test(lines[at + 1] ?? '')) return undefined
  if (!codexBox(lines.slice(at + 2))) return undefined

  const waiting = Number(CODEX_ASKED.exec(lines[at] ?? '')?.[1])
  const turn = lines.slice(lastIndex(lines.slice(0, at), l => l.startsWith('› ')) + 1, at)
  const titles = turn.flatMap((l, i) => (CODEX_ASKS.test(l) ? [i] : []))
  const [first] = titles
  const unread: TerminalPrompt = {
    kind: 'raw',
    closed: true,
    excerpt: '',
    canCancel: false,
    fingerprint: `codex\0${waiting}`,
  }
  if (first === undefined || titles.length !== waiting) return unread
  const end = turn.findIndex((l, i) => i > first && /^\S/.test(l))
  const block = turn.slice(first, end < 0 ? undefined : end).map(l => l.replace(CODEX_ASKS, ' '))
  const from = block.findIndex(l => CODEX_CHOICE.test(l))
  const labels = (from < 0 ? [] : block.slice(from)).reduce<string[][]>((all, l) => {
    if (CODEX_CHOICE.test(l)) all.push([l.slice(3)])
    else all.at(-1)?.push(l)
    return all
  }, [])
  if (labels.length >= MAX_OPTIONS) return unread
  const options = labels.map((l, i) => ({ number: i + 1, label: joined(l), selected: i === 0 }))
  const other = { number: options.length + 1, label: CODEX_NO_ANSWER, selected: !options.length }
  return codexMenu(
    true,
    waiting,
    block.slice(0, from < 0 ? undefined : from).map(l => l.slice(2)),
    [...options, { ...other, writeIn: true }],
  )
}

/** Codex's question once opened, in the place of its input box; `raw` where not all of it shows. */
function codexOpened(lines: string[]): TerminalPrompt | undefined {
  const hint = lastIndex(lines, l => !l.trim()) + 1
  const keys = joined(lines.slice(hint))
  if (!CODEX_OPENED_HINT.test(keys)) return undefined
  const excerpt = buildRawExcerpt(lines.slice(0, hint))
  const unread: TerminalPrompt = {
    kind: 'raw',
    closed: false,
    excerpt,
    canCancel: false,
    fingerprint: `raw\0${excerpt}`,
  }

  const asked = trimEdgeBlank(lines.slice(lastIndex(lines, l => CODEX_QUEUE.test(l)) + 1, hint))
  const count = /^\s*\d+ of (\d+)\s*$/.exec(asked[0] ?? '')
  const from = lastIndex(asked, l => !l.trim()) + 1
  const question = asked.slice(count ? 1 : 0, from).map(l => l.slice(2))
  const rows = asked
    .slice(from)
    .reduce<{ number: number; selected: boolean; lines: string[] }[]>((all, l) => {
      const m = CODEX_OPTION.exec(l)
      if (m) all.push({ number: Number(m[2]), selected: m[1] === '›', lines: [m[3] ?? ''] })
      else all.at(-1)?.lines.push(l)
      return all
    }, [])
  // Without options, the words alone.
  const taken = rows.length ? rows : [{ number: 1, selected: true, lines: asked.slice(from) }]
  if (
    /\boption \d+\/\d+/.test(keys) ||
    !question.some(l => l.trim()) ||
    taken.length > MAX_OPTIONS ||
    taken.some((o, i) => o.number !== i + 1) ||
    taken.filter(o => o.selected).length !== 1
  ) {
    return unread
  }
  const empty = rows.length ? 'Other' : CODEX_NO_ANSWER
  const options = taken.map(({ number, selected, lines }, i): TerminalPromptOption => {
    const label = joined(lines)
    if (i < taken.length - 1) return { number, label, selected }
    const typed = label === empty ? {} : { typed: label, typedEnd: lines.length >= CODEX_WORD_ROWS }
    return { number, label, selected, writeIn: true, ...typed }
  })
  return codexMenu(false, Number(count?.[1] ?? 1), question, options)
}

/** A narrow terminal wraps the key hints: the last paragraph in one line, where it is them. */
function joinHints(lines: string[]): string[] {
  const from = lastIndex(lines, l => !l.trim()) + 1
  const last = lines.slice(from)
  const wrapped = from > 0 && last.length > 1 && last.length <= MAX_FOOTER_LINES
  if (!wrapped || !HINT_START.test(last[0]?.trim() ?? '') || last.some(l => OPTION_START.test(l)))
    return lines
  return [...lines.slice(0, from), joined(last)]
}

/** Parses a visible terminal screen snapshot into a single-select menu, checkbox multi-select
 * menu, or safe `raw` excerpt. */
export function parseTerminalPrompt(screen: string): TerminalPrompt | undefined {
  const rawLines = screen.replace(/\r\n?/g, '\n').split('\n')
  const shown = trimTrailingBlank(rawLines)
  if (!shown.length) return undefined
  const codex = codexClosed(shown) ?? codexOpened(shown)
  if (codex) return codex
  const trimmed = joinHints(shown)

  const { content, canCancel: footerCancel, hasMultiSelectHint, more } = stripFooter(trimmed)
  const above = more ? { more } : {}
  if (!content.length) return undefined

  const rawFallback = (): TerminalPrompt => {
    const excerpt = buildRawExcerpt(content)
    return {
      kind: 'raw',
      ...above,
      excerpt,
      ...(shown.some((_, i) => codexBox(shown.slice(i))) ? { box: true } : {}),
      canCancel: footerCancel,
      fingerprint: `raw\0${more ?? ''}\0${timeless(excerpt)}`,
    }
  }

  // Locate option start lines in the dialog region.
  const hits: OptionHit[] = []
  for (let i = 0; i < content.length; i += 1) {
    const line = content[i] ?? ''
    const m = OPTION_START.exec(line)
    if (!m?.[3] || !m[4]) continue
    hits.push({
      lineIndex: i,
      number: Number(m[3]),
      selected: Boolean(m[2]),
      firstLine: m[4].trim(),
    })
  }

  if (hits.length < 2) return rawFallback()

  // Walk backward from the last hit to collect the trailing sequential `1..N` menu.
  const lastHit = hits[hits.length - 1]
  if (!lastHit || lastHit.number < 2) return rawFallback()

  const menuHits: OptionHit[] = [lastHit]
  let expected = lastHit.number - 1
  for (let i = hits.length - 2; i >= 0 && expected >= 1; i -= 1) {
    const prev = hits[i]
    const next = menuHits[0]
    if (!prev || !next) break
    if (prev.number !== expected) return rawFallback()
    const between = content.slice(prev.lineIndex + 1, next.lineIndex)
    if (between.some(l => !l.trim() || HR_LINE.test(l) || BOX_TOP.test(l) || BOX_BOTTOM.test(l))) {
      return rawFallback()
    }
    menuHits.unshift(prev)
    expected -= 1
  }

  if (expected !== 0 || menuHits.length < 2 || menuHits.length > MAX_OPTIONS) return rawFallback()

  // Ensure the menu sits at the bottom of the dialog (no trailing paragraph after a blank line).
  const lastOptionLine = lastHit.lineIndex
  const afterLast: string[] = []
  let sawBlankAfterLast = false
  let nonEmptyAfterBlank = 0
  for (let i = lastOptionLine + 1; i < content.length; i += 1) {
    const line = content[i] ?? ''
    if (!line.trim()) {
      sawBlankAfterLast = true
      continue
    }
    if (HR_LINE.test(line) || BOX_TOP.test(line) || BOX_BOTTOM.test(line)) {
      return rawFallback()
    }
    if (sawBlankAfterLast) {
      nonEmptyAfterBlank += 1
    } else {
      afterLast.push(line.trim())
    }
  }
  if (nonEmptyAfterBlank > 1) return rawFallback()

  // Require exactly one active cursor marker (`>`, `❯`, `›`, `▸`).
  const selectedIndices = menuHits.flatMap((h, idx) => (h.selected ? [idx] : []))
  if (selectedIndices.length !== 1) return rawFallback()
  const selectedIndex = selectedIndices[0] ?? 0

  // Assemble full labels by joining wrapped continuation lines for each option.
  const rawOptions: TerminalPromptOption[] = menuHits.map((hit, idx) => {
    const nextStart = menuHits[idx + 1]?.lineIndex
    const contLines =
      nextStart !== undefined
        ? content
            .slice(hit.lineIndex + 1, nextStart)
            .map(l => l.trim())
            .filter(Boolean)
        : afterLast
    const hints = contLines.filter(l => KEY_HINT.test(l))
    const words = contLines.filter(l => !KEY_HINT.test(l))
    // Words typed in a free-text row are not split, whatever spaces they have.
    const writeIn = WRITE_IN.test(joined([hit.firstLine, ...words])) || hints.some(h => WRITE_IN_HINT.test(h))
    const [, first = hit.firstLine, beside] = (writeIn ? undefined : COLUMNS.exec(hit.firstLine)) ?? []
    // A description wraps within its own column.
    const label = joined(beside ? [first] : [first, ...words])
    const description = beside ? joined([beside, ...words]) : undefined
    return {
      number: hit.number,
      label,
      selected: hit.selected,
      ...(description ? { description } : {}),
      ...(writeIn ? { writeIn: true } : {}),
      ...(writeIn && !WRITE_IN.test(label) ? { typed: label } : {}),
    }
  })

  const firstOptionLine = menuHits[0]?.lineIndex ?? 0
  const { heading, body } = extractContext(content, firstOptionLine, !!more)
  const canCancel = footerCancel || rawOptions.some(o => CANCEL_HINT.test(o.label))
  // All that is asked, to tell it from the next: a plan too, though the body leaves it to the chat.
  const plan = content.findIndex((l, i) => i < firstOptionLine && PLAN_TOP.test(l))
  const whole = plan < 0 ? body : content.slice(plan, firstOptionLine).join('\n')
  const asked = `${more ?? ''}\n${timeless(whole)}`

  const hasCheckboxes = rawOptions.some(o => CHECKBOX_PREFIX.test(o.label))
  if (hasCheckboxes) {
    const options: TerminalPromptMultiOption[] = rawOptions.map(o => {
      const m = CHECKBOX_PREFIX.exec(o.label)
      if (!m?.[1] || !m[2]) return o
      return {
        number: o.number,
        label: m[2].trim(),
        selected: o.selected,
        checked: CHECKED_MARK.test(m[1]),
      }
    })
    const optionKey = options
      .map(o => `${o.number}:${o.checked === undefined ? '-' : o.checked ? '1' : '0'}:${o.label}`)
      .join('\n')
    const fingerprint = `multiselect\0${heading ?? ''}\0${asked}\0${selectedIndex}\0${optionKey}`
    return {
      kind: 'multiselect',
      ...above,
      ...(heading ? { heading } : {}),
      body,
      options,
      selectedIndex,
      canCancel,
      fingerprint,
    }
  }

  // Footer advertised Space multi-select, but no checkboxes were found: degrade safely.
  if (hasMultiSelectHint) return rawFallback()

  const optionKey = rawOptions.map(o => `${o.number}:${o.label}`).join('\n')
  const fingerprint = `menu\0${heading ?? ''}\0${asked}\0${selectedIndex}\0${optionKey}`

  return {
    kind: 'menu',
    ...above,
    ...(heading ? { heading } : {}),
    body,
    options: rawOptions,
    selectedIndex,
    canCancel,
    fingerprint,
  }
}

/** Computes the individual `agent.send_keys` steps to move from `selectedIndex` to `targetIndex` and confirm. */
export function answerKeySteps(selectedIndex: number, targetIndex: number): string[] {
  const delta = targetIndex - selectedIndex
  const dir = delta > 0 ? 'down' : 'up'
  return [...Array<string>(Math.abs(delta)).fill(dir), 'enter']
}

/** Keys that move to option `targetIndex`, the free-text row, clear any words typed there, type
 * `words` and press Enter. */
export function writeInKeySteps(
  selectedIndex: number,
  targetIndex: number,
  words: string,
  typed: boolean,
): string[] {
  const moves = answerKeySteps(selectedIndex, targetIndex).slice(0, -1)
  const keys = [...words.replace(/\s+/g, ' ').trim()].map(c => (c === ' ' ? 'space' : c))
  return [...moves, ...(typed ? ['ctrl+u'] : []), ...keys, 'enter']
}

/** Computes minimal `up`/`down` + `space` steps to reach `desiredChecked` (by 1-based option
 * `number`) and submits with `enter` while positioned on a checkbox row (never on `Write-in...`). */
export function multiSelectKeySteps(
  selectedIndex: number,
  options: readonly TerminalPromptMultiOption[],
  desiredChecked: ReadonlySet<number>,
): string[] {
  const steps: string[] = []
  let cursor = selectedIndex

  const moveTo = (target: number) => {
    const delta = target - cursor
    if (delta === 0) return
    const dir = delta > 0 ? 'down' : 'up'
    for (let i = 0; i < Math.abs(delta); i += 1) steps.push(dir)
    cursor = target
  }

  for (let idx = 0; idx < options.length; idx += 1) {
    const opt = options[idx]
    if (!opt || opt.checked === undefined) continue
    const want = desiredChecked.has(opt.number)
    if (want !== opt.checked) {
      moveTo(idx)
      steps.push('space')
    }
  }

  if (options[cursor]?.checked === undefined) {
    const firstCheckbox = options.findIndex(o => o.checked !== undefined)
    if (firstCheckbox >= 0) moveTo(firstCheckbox)
  }

  steps.push('enter')
  return steps
}
