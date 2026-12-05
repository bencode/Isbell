// Antigravity CLI (agy)'s transcript (a JSON line per step): user inputs wrapped in
// <USER_REQUEST>, planner responses with thinking, text and tool calls whose args are JSON-encoded
// strings, followed in order by GENERIC tool result steps.

import { splitUploads } from '../files/uploads'
import { editOf, isObject, targetOf } from './tools'
import type { Entry } from './types'

const text = (v: unknown) => (typeof v === 'string' ? v : '')

const USER_REQUEST = /^\s*<USER_REQUEST>\r?\n?([\s\S]*)\r?\n?<\/USER_REQUEST>/
const USER_REQUEST_OPEN = /^\s*<USER_REQUEST>\r?\n?/
const STEP_TIMESTAMPS = /^(?:(?:Created|Completed) At: [^\r\n]*\r?\n)+/

// agy's tools by Claude Code's names, as the chat shows them.
const TOOLS: Readonly<Record<string, string>> = {
  run_command: 'Bash',
  read_file: 'Read',
  write_file: 'Write',
  edit_file: 'Edit',
  search_web: 'WebSearch',
  invoke_subagent: 'Agent',
}

function unwrapRequest(raw: string): string {
  const m = USER_REQUEST.exec(raw)
  if (m) return m[1] ?? ''
  return raw.replace(USER_REQUEST_OPEN, '')
}

/** Each value in agy's transcript tool_calls[].args is stored as a JSON-encoded string. */
function unwrapValue(v: unknown): unknown {
  if (typeof v !== 'string') return v
  try {
    return JSON.parse(v)
  } catch {
    return v
  }
}

function unwrapArgs(raw: unknown): Record<string, unknown> | undefined {
  if (!isObject(raw)) return undefined
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(raw)) out[k] = unwrapValue(v)
  return out
}

/** Maps agy tool arguments onto Claude Code's field names so `targetOf` and `editOf` work unchanged. */
function inputOf(name: string, raw: unknown): Record<string, unknown> | undefined {
  const args = unwrapArgs(raw)
  if (!args) return undefined
  const out: Record<string, unknown> = { ...args }
  if (name === 'Bash' && 'CommandLine' in args) out.command = args.CommandLine
  if ((name === 'Read' || name === 'Write' || name === 'Edit') && 'Path' in args) out.file_path = args.Path
  if (name === 'Write' && 'Content' in args) out.content = args.Content
  if (name === 'Edit') {
    if ('Target' in args) out.old_string = args.Target
    if ('Replacement' in args) out.new_string = args.Replacement
    if (Array.isArray(args.Edits)) {
      out.edits = args.Edits.filter(isObject).map(e => ({
        old_string: e.Target,
        new_string: e.Replacement,
      }))
    }
  }
  if (name === 'Agent') {
    const desc = args.Role ?? args.Prompt
    if (desc !== undefined) out.description = desc
  }
  return out
}

const timeOf = (line: Record<string, unknown>) => Date.parse(text(line.created_at)) || 0

export function agyEntries(lines: unknown[]): Entry[] {
  const out: Entry[] = []
  let pendingTools: string[] = []
  let turnStartAt = 0
  let stepSeq = 0

  for (const raw of lines) {
    if (!isObject(raw)) continue
    const type = text(raw.type)
    const status = text(raw.status)
    const at = timeOf(raw)
    const step = typeof raw.step_index === 'number' ? raw.step_index : stepSeq
    stepSeq += 1

    if (type === 'USER_INPUT') {
      pendingTools = []
      turnStartAt = at
      const words = unwrapRequest(text(raw.content))
      const { text: said, images } = splitUploads(words)
      if (!said.trim() && !images.length) continue
      const id = typeof raw.step_index === 'number' ? `step ${raw.step_index}` : String(at || step)
      out.push({ kind: 'you', id, at, you: { text: said, images, data: [] } })
      continue
    }

    if (type === 'PLANNER_RESPONSE') {
      pendingTools = []
      const model = text(raw.model)
      if (model) out.push({ kind: 'model', model })
      const thinking = text(raw.thinking).trim()
      if (thinking) out.push({ kind: 'item', at, item: { kind: 'thinking', text: thinking } })
      const content = text(raw.content)
      if (content.trim()) out.push({ kind: 'item', at, item: { kind: 'text', text: content } })
      const calls = Array.isArray(raw.tool_calls) ? raw.tool_calls.filter(isObject) : []
      for (const [i, call] of calls.entries()) {
        const rawName = text(call.name)
        if (!rawName) continue
        const name = TOOLS[rawName] ?? rawName
        const input = inputOf(name, call.args)
        const edit = editOf(name, input)
        const id = `${step}:${i}`
        pendingTools.push(id)
        out.push({
          kind: 'item',
          at,
          item: {
            kind: 'tool',
            id,
            name,
            target: targetOf(name, input),
            error: false,
            ...(edit ? { edit } : {}),
            done: false,
          },
        })
      }
      if (status === 'CANCELED') {
        out.push({ kind: 'item', at, item: { kind: 'note', note: 'interrupted' } })
      } else if (status === 'ERROR') {
        const err = text(raw.error)
        out.push({ kind: 'item', at, item: { kind: 'note', note: 'failed', ...(err ? { text: err } : {}) } })
      }
      if (calls.length === 0 && status === 'DONE') {
        const took = turnStartAt > 0 && at > turnStartAt ? at - turnStartAt : undefined
        out.push(took !== undefined ? { kind: 'end', took } : { kind: 'end' })
      }
      continue
    }

    if (type === 'GENERIC' && text(raw.source) === 'MODEL') {
      const id = pendingTools.shift()
      if (!id) continue
      const stripped = text(raw.content).replace(STEP_TIMESTAMPS, '')
      const errText = text(raw.error)
      const error = status === 'ERROR' || status === 'CANCELED' || Boolean(errText)
      out.push({ kind: 'result', id, output: stripped || errText, error })
      continue
    }

    if (type === 'ERROR_MESSAGE') {
      const msg = text(raw.error) || text(raw.content)
      out.push({ kind: 'item', at, item: { kind: 'note', note: 'failed', ...(msg ? { text: msg } : {}) } })
    }
  }

  return out
}
