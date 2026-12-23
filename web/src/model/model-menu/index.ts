// The menu each agent's /model opens, read off its visible screen: what can be chosen, where its
// cursor stands, and the keys it takes, which decide whether a choice is for this session only.
// Formats as Claude Code 2.1.355, Codex 0.179, pi 1.9 and agy 1.6.2 draw them (screens/); what does
// not match is not taken for a menu.

export type Row = {
  /** Tells it from the others, two of which may read alike. */
  key: string
  label: string
  note?: string
  /** What the session is set to. */
  current: boolean
  /** The menu's cursor is on it. */
  at: boolean
}

export type ModelMenu = {
  /** Choosing a model, how hard it thinks, or whether to switch after all. */
  step: 'models' | 'levels' | 'confirm'
  title: string
  /** What the menu says before its rows. */
  body?: string
  /** Those on the screen: a long list shows a part. */
  rows: Row[]
  /** How many more are known to be over and under them. */
  above: number
  below: number
  /** How hard the model under the cursor is to think, where the same menu sets it. */
  effort?: string
  /** What the list is narrowed by, where it can be. */
  search?: string
  /** The keys the menu says it takes, with what it says they do. */
  keys: Readonly<Record<string, string>>
  fingerprint: string
}

type Found = Omit<ModelMenu, 'fingerprint'>

// "↑/↓ to navigate", "s session", "Escape/Ctrl+C to cancel".
const KEY = /^(\S+)(?: to)? (.+)$/

const keysOf = (parts: string[]): Record<string, string> =>
  Object.fromEntries(
    parts.flatMap(part => {
      const [, keys = '', does = ''] = KEY.exec(part.trim()) ?? []
      return keys
        .toLowerCase()
        .split('/')
        .filter(Boolean)
        .map(k => [k === 'escape' ? 'esc' : k, does])
    }),
  )

const lastIndex = (lines: string[], test: (line: string) => boolean): number =>
  lines.reduce((last, line, i) => (test(line) ? i : last), -1)

/** The first lines together, up to a blank one. */
function firstBlock(lines: string[]): string[] {
  const from = lines.findIndex(l => l.trim())
  if (from < 0) return []
  const length = lines.slice(from).findIndex(l => !l.trim())
  return lines.slice(from, length < 0 ? undefined : from + length)
}

const TITLES: Record<string, [RegExp, ModelMenu['step']][]> = {
  claude: [
    [/^\s+Select model$/, 'models'],
    [/^\s+Switch model\?$/, 'confirm'],
  ],
  codex: [
    [/^\s+Select Model and Effort$/, 'models'],
    [/^\s+Select Reasoning Level for \S/, 'levels'],
    [/^\s+Advanced Reasoning$/, 'levels'],
  ],
}

// "  ❯ 1. Default (recommended) ✔  Use the default model", "› 3. High (current)    Greater …".
const NUMBERED = /^\s*([❯›])?\s*[↑↓]?\s*(\d+)\.\s+(.*)$/
const CURRENT = /\s*(?:✔|\(current\))/
const MORE = /^\s*… \+(\d+) /
const EFFORT = /^\s*\S (\S+) effort\b/

/** Claude Code's and Codex's: a title, numbered rows whose notes wrap in their own column, and the
 * keys at the very bottom of the screen. */
function numbered(kind: string, lines: string[]): Found | undefined {
  const titles = TITLES[kind] ?? []
  const start = lastIndex(lines, l => titles.some(([title]) => title.test(l)))
  const title = lines[start]?.trim()
  const step = titles.find(([re]) => re.test(lines[start] ?? ''))?.[1]
  if (!title || !step) return undefined

  const rest = lines.slice(start + 1)
  const first = rest.findIndex(l => NUMBERED.test(l))
  if (first < 0) return undefined
  const length = rest.slice(first).findIndex(l => !l.trim() || l.trim() === '↓')
  if (length < 0) return undefined
  const list = rest.slice(first, first + length)
  const after = rest.slice(first + length)
  const keys = keysOf(
    after
      .slice(lastIndex(after, l => !l.trim() || l.trim() === '↓') + 1)
      .map(l => l.trim())
      .join(' ')
      .split(' · '),
  )
  // Not a list in a reply, over the input box.
  if (!keys.esc || !keys.enter || after.some(l => NUMBERED.test(l))) return undefined

  const rows: Row[] = []
  for (const line of list) {
    const m = NUMBERED.exec(line)
    const last = rows.at(-1)
    if (m) {
      const [label = '', ...note] = (m[3] ?? '').split(/\s{2,}/)
      rows.push({
        key: m[2] ?? '',
        label: label.replace(CURRENT, '').trim(),
        ...(note.length ? { note: note.join(' ') } : {}),
        current: CURRENT.test(label),
        at: !!m[1],
      })
    } else if (last && !MORE.test(line)) {
      if (last.note === undefined) last.label += ` ${line.trim()}`
      else last.note += ` ${line.trim()}`
    }
  }
  const effort = after.map(l => EFFORT.exec(l)?.[1]).find(Boolean)
  const body = rest
    .slice(0, first)
    .map(l => l.trim())
    .filter(l => l && l !== '↑')
    .join(' ')
  const more = [...list, ...after].map(l => MORE.exec(l)?.[1]).find(Boolean)
  return {
    step,
    title,
    ...(body ? { body } : {}),
    rows,
    above: rest.slice(0, first).some(l => l.trim() === '↑') ? 1 : 0,
    below: more ? Number(more) : after.some(l => l.trim() === '↓') ? 1 : 0,
    ...(effort ? { effort: effort.toLowerCase() } : {}),
    keys,
  }
}

const PI_KEYS = /^\s+Enter to select · Ctrl\+S to set as/
const PI_ROW = /^([→ ]) ([✓ ]) (\S+)(?: (.*))?$/
const PI_COUNT = /^\s+\((\d+)\/(\d+)\)$/

/** pi's: words to narrow the list by, and a window of it around the cursor; what does not fit a
 * line goes on at the start of the next. */
function pi(lines: string[]): Found | undefined {
  const hints = lastIndex(lines, l => PI_KEYS.test(l))
  const input = lastIndex(lines.slice(0, Math.max(hints, 0)), l => /^>(?: |$)/.test(l))
  // Its reply box, between two rules, is away meanwhile: with it, this is text quoted.
  if (input < 0 || lines.slice(hints).filter(l => /^─+$/.test(l)).length > 1) return undefined
  const list = firstBlock(lines.slice(input + 1, hints))
  const wrapped: string[] = []
  for (const line of list) {
    const last = wrapped.length - 1
    if (last < 0 || PI_ROW.test(line) || PI_COUNT.test(line)) wrapped.push(line)
    else wrapped[last] += ` ${line.trim()}`
  }
  const rows = wrapped.flatMap((line): Row[] => {
    const m = PI_ROW.exec(line)
    if (!m) return []
    const [, cursor, set, label = '', note] = m
    const key = note ? `${label} ${note}` : label
    return [{ key, label, ...(note ? { note } : {}), current: set === '✓', at: cursor === '→' }]
  })
  const [, n = 0, of = 0] = (wrapped.map(l => PI_COUNT.exec(l)).find(Boolean) ?? []).map(Number)
  const at = rows.findIndex(r => r.at)
  // Its keys may be wrapped too.
  const keys = keysOf(
    lines
      .slice(hints)
      .slice(0, 3)
      .filter(l => /Enter to|Ctrl\+/.test(l))
      .map(l => l.trim())
      .join(' ')
      .split(/ · ?/),
  )
  return {
    step: 'models',
    title: 'Select model',
    rows,
    above: Math.max(0, n - 1 - at),
    below: Math.max(0, of - n - (rows.length - 1 - at)),
    search: lines[input]?.slice(1).trim() ?? '',
    keys,
  }
}

const AGY_ROW = /^([> ]) (\S.*)$/
const MARKS = /[●○◉]/g

/** agy's: rows without numbers, and a slider for how hard the one under the cursor is to think. */
function agy(lines: string[]): Found | undefined {
  const start = lastIndex(lines, l => l === 'Switch Model')
  if (start < 0) return undefined
  const rest = lines.slice(start + 1)
  const rule = rest.findIndex(l => /^\s+─+$/.test(l))
  const hints = rest.findIndex(l => l.startsWith('Keyboard:'))
  if (rule < 0 || hints < rule) return undefined
  const list = firstBlock(rest.slice(rule + 1, hints))
  const rows = list.flatMap((line): Row[] => {
    const m = AGY_ROW.exec(line)
    if (!m) return []
    const label = (m[2] ?? '').replace(CURRENT, '').trim()
    return [{ key: label, label, current: CURRENT.test(line), at: m[1] === '>' }]
  })
  const slider = rest.findIndex(l => /^\s+Effort\s/.test(l))
  const level = [...(rest[slider] ?? '').matchAll(MARKS)].findIndex(([mark]) => mark === '◉')
  const effort = slider < 0 || level < 0 ? undefined : rest[slider + 1]?.trim().split(/\s+/)[level]
  const keyLines = firstBlock(rest.slice(hints))
  const keys = keysOf(
    keyLines
      .map(l => l.replace('Keyboard:', '').trim())
      .join('  ')
      .split(/\s{2,}/),
  )
  return {
    step: 'models',
    title: 'Switch Model',
    rows,
    above: 0,
    below: 0,
    ...(effort ? { effort } : {}),
    keys,
  }
}

/** The /model menu on the screen of an agent of `kind`; undefined where it shows none. */
export function readModelMenu(kind: string | undefined, screen: string): ModelMenu | undefined {
  const lines = screen
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map(l => l.trimEnd())
  while (lines.length && !lines.at(-1)) lines.pop()
  const found =
    kind === 'claude' || kind === 'codex'
      ? numbered(kind, lines)
      : kind === 'pi'
        ? pi(lines)
        : kind === 'agy'
          ? agy(lines)
          : undefined
  if (!found) return undefined
  // pi's list may be narrowed to nothing; else a menu has its cursor on a row.
  if (found.rows.filter(r => r.at).length !== (found.rows.length || !found.search ? 1 : 0)) return undefined
  const { title, rows, effort = '', search = '' } = found
  const fingerprint = [title, effort, search, ...rows.map(r => `${r.at ? '>' : ' '}${r.key} ${r.label}`)]
  return { ...found, fingerprint: fingerprint.join('\n') }
}

/** The key that takes the row under the cursor without making it the agent's default: `s` where the
 * menu has it, else Enter where the menu does not say it saves; undefined where only a default can be
 * set. agy's Enter does set its default, which its menu does not say. */
export function commitKey(menu: ModelMenu): 's' | 'enter' | undefined {
  if (menu.keys.s) return 's'
  return menu.keys.enter && !/default|save/i.test(menu.keys.enter) ? 'enter' : undefined
}

/** What a tap on a row does: where the same menu also sets how hard the model thinks, only move to
 * it. */
export const tapOf = (kind: string | undefined, menu: ModelMenu): 'move' | 'commit' =>
  menu.step === 'models' && (kind === 'claude' || kind === 'agy') ? 'move' : 'commit'

/** The agents whose /model is worked from the chat. */
export const switchesModel = (kind: string | undefined) =>
  kind === 'claude' || kind === 'codex' || kind === 'pi' || kind === 'agy'

const SET =
  /⎿\s+Set model to (.+?)(?: \(default\))?(?: for this session only| and saved as your default for new sessions)(?: with (\S+) effort)?(?= {2}|\n|$)/g

/** What Claude Code says it was just set to, which its record tells only once it has replied. */
export function switched(
  kind: string | undefined,
  screen: string,
): { model: string; effort?: string } | undefined {
  if (kind !== 'claude') return undefined
  // Its own words may wrap; a reply since then is told by its bullet.
  const text = screen.replace(/[ \t]+$/gm, '').replace(/\n {5}(?=\S)/g, ' ')
  const last = [...text.matchAll(SET)].at(-1)
  if (!last?.[1] || /^⏺/m.test(text.slice(last.index))) return undefined
  return { model: last[1], ...(last[2] ? { effort: last[2] } : {}) }
}
