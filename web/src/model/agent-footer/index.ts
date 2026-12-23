// What an agent shows under its input box, read off its visible screen: the mode it is in, its
// model and effort, and how full its context is, each as far as that agent shows it. Formats as
// Claude Code 2.1.341, Codex 0.173, pi 1.8 and agy 1.5.28 draw them (screens/, recorded by
// scripts/capture-footers.sh); what does not match is left unread rather than guessed. Where the
// agent's hook reports them (pi's settings, Claude Code's mode), what it reports goes with what the
// screen shows, as `withReported` says. Also how to press the agent's own ⇧Tab and see it taken.

/** `bypass`: Claude Code's mode for skipping permission prompts, which ⇧Tab passes through only
 * where it was started with it allowed. */
export type Mode = 'auto' | 'normal' | 'edits' | 'plan' | 'bypass'

export type Footer = {
  mode?: Mode
  model?: string
  effort?: string
  /** pi only: the share of its context window used, in percent, and the window as pi writes it;
   * the share is unknown for a while after the context is compacted. */
  context?: { used?: number; window: string }
}

// The last lines that are not blank, their trailing spaces taken off.
const tail = (screen: string, n: number) =>
  screen
    .split('\n')
    .map(l => l.trimEnd())
    .filter(Boolean)
    .slice(-n)

// "⏵⏵ auto mode on (shift+tab to cycle) · ← 1 agent", "⏸ manual mode on · …", "⏵⏵ accept edits on",
// "⏵⏵ bypass permissions on".
const CLAUDE_MODE = /^\s+\S+ (auto|manual|accept edits|plan|bypass permissions)(?: mode)? on(?=\s|$)/
const CLAUDE_MODES: Record<string, Mode> = {
  auto: 'auto',
  manual: 'normal',
  'accept edits': 'edits',
  plan: 'plan',
  'bypass permissions': 'bypass',
}

// Where auto mode is off, the default mode is shown by no mode, only the hints.
const CLAUDE_HINTS = /^\s+\? for shortcuts\b/

function claude(screen: string): Footer | undefined {
  const last = tail(screen, 1)[0] ?? ''
  const name = CLAUDE_MODE.exec(last)?.[1]
  const mode = name ? CLAUDE_MODES[name] : CLAUDE_HINTS.test(last) ? 'normal' : undefined
  return mode ? { mode } : undefined
}

// The hints line; "← for agents" comes and goes with Codex's agents.
const HINTS = /^\s+(?:← for agents · )?\? for shortcuts\b/
// At a line's end, so as not to be taken from a thread's title.
const PLAN = /\s(?:·\s+)?Plan mode(?: \(.*\))?$/
const EFFORTS = new Set(['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'])

// "  glm-5.4 low · <cwd> · <title>" over "  ← for agents · ? for shortcuts", the latter ending in
// "Plan mode (⇧tab to cycle)" in Plan mode.
function codex(screen: string): Footer | undefined {
  const [status, hints] = tail(screen, 2)
  if (!status || !hints || !HINTS.test(hints) || !/^ {2}\S/.test(status)) return undefined
  const words = (status.trim().split(' · ')[0] ?? '').split(' ')
  const last = words.at(-1) ?? ''
  const split = words.length > 1 && EFFORTS.has(last)
  return {
    // 0.164 put the Plan mark at the end of the status line, 0.173 on the hints line.
    mode: [hints, status].some(l => PLAN.test(l)) ? 'plan' : 'normal',
    model: (split ? words.slice(0, -1) : words).join(' '),
    ...(split ? { effort: last } : {}),
  }
}

// "? for shortcuts      auto · Gemini 4 Neon · high"; in the default mode without the mode.
// What runs in the background follows, each with its command: " · 1 subagent · /agents · 1 task(s) · /tasks".
const AGY = /^\? for shortcuts\s{2,}(.+?)(?: · \d+ [^·]+ · \/\S+)*$/
const AGY_MODES: Record<string, Mode> = { auto: 'auto', plan: 'plan', 'accept-edits': 'edits' }

function agy(screen: string): Footer | undefined {
  const parts = AGY.exec(tail(screen, 1)[0] ?? '')?.[1]?.split(' · ')
  if (!parts || parts.length < 2 || parts.length > 3) return undefined
  // Two parts are a model and its effort in the default mode, or a mode and a model without one.
  const shown = parts.length === 2 ? AGY_MODES[parts[0] ?? ''] : undefined
  if (shown) return { mode: shown, model: parts[1] ?? '' }
  const [model = '', effort = ''] = parts.slice(-2)
  const mode = parts.length === 3 ? AGY_MODES[parts[0] ?? ''] : 'normal'
  return mode ? { mode, model, effort } : undefined
}

// Stats on the left, the model on the right after two spaces or more: "↑1.2k ↓345 R12k $0.012
// 12.3%/1.0M (auto)      (codeplan) deepseek-v4.1-flash • high"; "?/1.0M" once compacted; the
// thinking level, "thinking off" included, only for models that think; then where a routed model
// sent the turn. Extension statuses may take a line below it.
const PI =
  /(?:^|\s)(\?|\d+(?:\.\d+)?%)\/(\S+?)(?: \(auto\))?(?: • xp)?\s{2,}(?:\(\S+\) )?(\S+)(?: • (thinking off|\S+))?(?: → .*)?$/

function pi(screen: string): Footer | undefined {
  const m = tail(screen, 3)
    .reverse()
    .map(l => PI.exec(l))
    .find(Boolean)
  if (!m) return undefined
  const [, used = '', window = '', model = '', level] = m
  const effort = level === 'thinking off' ? 'off' : level
  return {
    model,
    ...(effort ? { effort } : {}),
    context: used === '?' ? { window } : { used: Number.parseFloat(used), window },
  }
}

const READERS: Record<string, (screen: string) => Footer | undefined> = { claude, codex, agy, pi }

/** What an agent of `kind` shows under its input box; undefined when its screen does not show it,
 * as while a question or a menu has taken its place. */
export const readFooter = (kind: string | undefined, screen: string): Footer | undefined =>
  kind ? READERS[kind]?.(screen) : undefined

/** Whether the footer of an agent of `kind` is read at all. */
export const readsFooter = (kind: string | undefined) => !!kind && kind in READERS

// Claude Code's permission modes, as its hook reports them.
const PERMISSION_MODES: Record<string, Mode> = {
  default: 'normal',
  auto: 'auto',
  plan: 'plan',
  acceptEdits: 'edits',
  bypassPermissions: 'bypass',
}

// A context window as pi's footer writes it: "1.0M", "200k".
const windowText = (tokens: number) =>
  tokens >= 1_000_000 ? `${(tokens / 1_000_000).toFixed(1)}M` : `${Math.round(tokens / 1000)}k`

/** Whether the hook of an agent of `kind` reports anything of its footer. */
export const reportsFooter = (kind: string | undefined) => kind === 'claude' || kind === 'pi'

/** What an agent's hook (integrations/agent-hook.sh) reported of its footer, from the tokens it gave
 * herdr: Claude Code's mode; pi's model, thinking level, and context ("12.3/1000000", "?/…" while
 * the share is unknown). Undefined where it reported none. */
export function reportedFooter(
  kind: string | undefined,
  token: (name: string) => string | undefined,
): Footer | undefined {
  if (kind === 'claude') {
    const mode = PERMISSION_MODES[token('isbell_mode') ?? '']
    return mode ? { mode } : undefined
  }
  const model = kind === 'pi' ? token('isbell_model') : undefined
  if (!model) return undefined
  const effort = token('isbell_effort')
  const [share = '', tokens = ''] = (token('isbell_context') ?? '').split('/')
  const window = Number(tokens)
  const used = Number.parseFloat(share)
  return {
    model,
    ...(effort ? { effort } : {}),
    ...(window > 0
      ? { context: { ...(Number.isFinite(used) ? { used } : {}), window: windowText(window) } }
      : {}),
  }
}

/** What is shown of an agent's footer: pi's reports over its screen, pi telling them as they change;
 * Claude Code's screen, else its hook's mode, which is reported only as it works and so may be behind
 * a ⇧Tab. */
export function withReported(
  kind: string | undefined,
  screen: Footer | undefined,
  reported: Footer | undefined,
): Footer | undefined {
  if (!reported) return screen
  if (kind !== 'pi') return screen ?? reported
  // pi's model and thinking level as it reports them, a model that does not think having none; its
  // context from the screen only where the report has none.
  return { ...(screen?.context ? { context: screen.context } : {}), ...reported }
}

export type FooterIo = {
  /** The agent's visible screen. */
  read: () => Promise<string>
  /** What its hook last reported of its footer, where it reports it. */
  reported?: () => Promise<Footer | undefined>
  /** Presses ⇧Tab once. */
  press: () => Promise<unknown>
  /** A while between reads. */
  pause: () => Promise<void>
  /** Still wanted. */
  live: () => boolean
}

const POLLS = 10

/** `footer`: the last one on the screen; `reported`: what the hook last reported, null where it is
 * behind the screen. */
export type Stepped = {
  end: 'done' | 'stuck' | 'gone'
  footer: Footer | undefined
  reported?: Footer | null
}

// ⇧Tab steps Claude Code, Codex and agy to their next mode, and pi to its next thinking level.
const same = (a: Footer, b: Footer) => a.mode === b.mode && a.effort === b.effort

type Reading = { seen: Footer | undefined; reported: Footer | undefined }

/**
 * Presses ⇧Tab once, as the agent's own terminal would, and reads the footer until the screen or the
 * agent's hook shows the step taken. `stuck` when neither does in time, or when no footer is on the
 * screen to begin with or after: a question may be up, and a ⇧Tab could answer it.
 */
export async function stepOnce(io: FooterIo, kind: string): Promise<Stepped> {
  const read = async (): Promise<Reading> => {
    const [screen, reported] = await Promise.all([io.read(), io.reported?.()])
    return { seen: readFooter(kind, screen), reported }
  }
  const shown = (r: Reading) => withReported(kind, r.seen, r.reported)
  const before = await read()
  const result = (end: Stepped['end'], r: Reading): Stepped => ({
    end,
    footer: r.seen,
    ...(r.reported ? { reported: r.reported } : {}),
  })
  if (!io.live()) return result('gone', before)
  if (!before.seen) return result('stuck', before)
  await io.press()
  const screenMoved = (r: Reading) => !!r.seen && !!before.seen && !same(r.seen, before.seen)
  const reportMoved = (r: Reading) => {
    const now = shown(r)
    const was = shown(before)
    return !!r.seen && !!now && !!was && !same(now, was)
  }
  let now = before
  for (let poll = 0; poll < POLLS && now.seen && !screenMoved(now) && !reportMoved(now); poll += 1) {
    await io.pause()
    if (!io.live()) return result('gone', now)
    now = await read()
  }
  if (!screenMoved(now) && !reportMoved(now)) return result('stuck', now)
  // The screen took the step and what is shown with the report is not yet what the screen shows:
  // the report is behind.
  const shownNow = shown(now)
  const behind = screenMoved(now) && !!now.seen && !!shownNow && !same(shownNow, now.seen)
  return { ...result('done', now), ...(behind ? { reported: null } : {}) }
}
