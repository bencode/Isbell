// The roles agents took on a machine (`isbell role`, crates/isbell/src/book/roles.rs): a name a
// session takes, kept with the sessions that took it and the role it reports to. Read only here.

import type { Run } from './herdr'
import { type Placed, placedKey } from './projects'
import { formatSkillDirective } from './skills'

export const rolesPath = '~/.isbell/roles.json'

const VERSION = 1

/** What the page reads of the file; the rest of it is for agents. */
export type Roles = {
  roles: { id: number; name: string; lead?: number }[]
  sessions: RoleSession[]
}

/** A session that took a role: where it ran, and when it took the role, in milliseconds. */
export type RoleSession = { role: number; agent: string; id: string; dir: string; at: number }

/** A running agent's role, and the name of the role it reports to. */
export type RoleOf = { name: string; lead?: string }

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

const isRole = (value: unknown) =>
  isObject(value) &&
  typeof value.id === 'number' &&
  typeof value.name === 'string' &&
  (value.lead === undefined || typeof value.lead === 'number')

const isSession = (value: unknown) =>
  isObject(value) &&
  typeof value.role === 'number' &&
  typeof value.agent === 'string' &&
  typeof value.id === 'string' &&
  typeof value.dir === 'string' &&
  typeof value.at === 'number'

const parsed = (text: string): unknown => {
  try {
    return JSON.parse(text)
  } catch (err) {
    if (err instanceof SyntaxError) return undefined
    throw err
  }
}

/** The roles `text` holds; undefined when it is no such file. */
export function parseRoles(text: string): Roles | undefined {
  const file = parsed(text)
  const ok =
    isObject(file) &&
    file.version === VERSION &&
    Array.isArray(file.roles) &&
    file.roles.every(isRole) &&
    Array.isArray(file.sessions) &&
    file.sessions.every(isSession)
  return ok ? (file as Roles) : undefined
}

type BookRole = Roles['roles'][number]

/** A role by its name, and the name of its lead. */
function named(book: Roles, role: BookRole): RoleOf {
  const lead = role.lead === undefined ? undefined : book.roles.find(r => r.id === role.lead)?.name
  return lead === undefined ? { name: role.name } : { name: role.name, lead }
}

/** The role session `run` took, if it took one. */
export function roleOf(book: Roles, run: Run): RoleOf | undefined {
  const session = book.sessions.find(s => s.agent === run.agent && s.id === run.id)
  const role = session && book.roles.find(r => r.id === session.role)
  return role && named(book, role)
}

/** The role of the name an agent's pane shows (`Session.role`), with its lead from the book. */
export function roleNamed(book: Roles | undefined, name: string): RoleOf {
  const role = book?.roles.find(r => r.name.toLowerCase() === name.toLowerCase())
  const lead = book && role && named(book, role).lead
  return lead === undefined ? { name } : { name, lead }
}

/** The most bytes a role's name takes, as `isbell role name` allows. */
const MAX_NAME_BYTES = 64

/** What naming an agent `name` comes to, as `isbell role name` takes it
 * (crates/isbell/src/book/roles.rs, `take`): not a name it takes; its name already; a role another
 * agent runs, in `pane`; a role of the book none runs, carried on with its `count` sessions and its
 * `lead`, leaving its own (which `goes` when it was alone in it); its own role, alone in it,
 * renamed `from`; its own role, not alone, left `from`; or a new role. */
export type NameOutcome =
  | { kind: 'format' }
  | { kind: 'same' }
  | { kind: 'taken'; name: string; pane: string }
  | { kind: 'join'; name: string; count: number; lead?: string; leaves?: { name: string; goes: boolean } }
  | { kind: 'rename'; from: string }
  | { kind: 'move'; from: string }
  | { kind: 'new' }

/** What naming an agent called `mine` (its role, if any) `name` comes to. `others`: the roles the
 * other agents of its machine run, by pane id; `book`: the machine's roles. */
export function nameOutcome(
  book: Roles | undefined,
  mine: string | undefined,
  name: string,
  others: Readonly<Record<string, string>>,
): NameOutcome {
  const line = name.trim() !== '' && !/[\r\n]/.test(name)
  const bytes = new TextEncoder().encode(name).length
  if (!line || bytes > MAX_NAME_BYTES || name.trim() !== name || /^\d+$/.test(name)) {
    return { kind: 'format' }
  }
  const key = name.toLowerCase()
  if (mine?.toLowerCase() === key) return { kind: 'same' }
  const running = Object.entries(others).find(([, role]) => role.toLowerCase() === key)
  if (running) return { kind: 'taken', name: running[1], pane: running[0] }
  const byName = (n: string) => book?.roles.find(r => r.name.toLowerCase() === n.toLowerCase())
  const count = (id: number) => book?.sessions.filter(s => s.role === id).length ?? 0
  // A role its session alone took goes when it leaves it, and is renamed rather than left.
  const own = mine === undefined ? undefined : byName(mine)
  const alone = !own || count(own.id) <= 1
  const existing = byName(name)
  if (book && existing) {
    const { lead } = named(book, existing)
    return {
      kind: 'join',
      name: existing.name,
      count: count(existing.id),
      ...(lead ? { lead } : {}),
      ...(mine ? { leaves: { name: mine, goes: alone } } : {}),
    }
  }
  if (!mine) return { kind: 'new' }
  return alone ? { kind: 'rename', from: mine } : { kind: 'move', from: mine }
}

/** Where an agent stands in the right column, the most urgent first. */
export const LANES = ['asking', 'running', 'finished', 'standing'] as const
export type Lane = (typeof LANES)[number]

/** The lanes, and after them the roles no agent runs. */
export const PLACES = [...LANES, 'away'] as const
export type Place = (typeof PLACES)[number]

/** An agent, or a role no agent runs, by its key, on the machine whose book its role is in. */
export type Member = { key: string; machine: string; lane: Place; role?: RoleOf }

/** Where an agent goes: the lane of its team, its team (by its lead's key), set in under the lead or
 * not, and the agent it reports to in the team. */
export type Placing = { key: string; lane: Place; team: string; depth: 0 | 1; under?: string }

/** A role is a name in one machine's book, whatever its case. */
export const roleKey = (machine: string, name: string) => `${machine}\n${name.toLowerCase()}`

/** A role no agent runs, with the session that took it last. */
export type Away = { key: string; machine: string; role: RoleOf; last?: RoleSession }

/** The roles in `book` of `machine` that are not among the `running`, by `roleKey`, in its order. */
export function awayRoles(machine: string, book: Roles, running: ReadonlySet<string>): Away[] {
  return book.roles
    .filter(r => !running.has(roleKey(machine, r.name)))
    .map(r => {
      const last = book.sessions
        .filter(s => s.role === r.id)
        .reduce<RoleSession | undefined>((a, s) => (a && a.at >= s.at ? a : s), undefined)
      const key = `away\n${roleKey(machine, r.name)}`
      return { key, machine, role: named(book, r), ...(last ? { last } : {}) }
    })
}

/** The members with one for each role: the first, which in the lanes' order is the most urgent. */
export function oneEach(members: Member[]): Member[] {
  const seen = new Set<string>()
  return members.filter(m => {
    if (!m.role) return true
    const key = roleKey(m.machine, m.role.name)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/** As Jun has them: an agent comes with the one it reports to, directly or through others, as a team
 * under the most urgent lane of any in it. The one at the top leads; the others are set in one level.
 * One whose lead is not among `members` comes alone. Each machine keeps its own roles, so a team is
 * all on one machine. */
export function teams(members: Member[]): Placing[] {
  // A role is one member at most, so its name finds that member.
  const running = new Map(
    members.flatMap(m => (m.role ? [[roleKey(m.machine, m.role.name), m] as const] : [])),
  )
  const leadOf = (m: Member) => (m.role?.lead ? running.get(roleKey(m.machine, m.role.lead)) : undefined)
  const topOf = (m: Member) => {
    const seen = new Set([m.key])
    let top = m
    for (let up = leadOf(top); up && !seen.has(up.key); up = leadOf(top)) {
      seen.add(up.key)
      top = up
    }
    return top
  }
  const tops = new Map(members.map(m => [m.key, topOf(m)]))
  const rank = (lane: Place) => PLACES.indexOf(lane)
  const laneOf = new Map<string, Place>()
  for (const m of members) {
    const team = tops.get(m.key)?.key ?? m.key
    const was = laneOf.get(team)
    if (was === undefined || rank(m.lane) < rank(was)) laneOf.set(team, m.lane)
  }
  return members.map(m => {
    const team = tops.get(m.key)?.key ?? m.key
    const lane = laneOf.get(team) ?? m.lane
    if (team === m.key) return { key: m.key, lane, team, depth: 0 }
    return { key: m.key, lane, team, depth: 1, under: leadOf(m)?.key ?? team }
  })
}

/** `keys`, in their order, with each team brought together where its first one is: its lead, then
 * each one after the one it reports to. */
export function clustered(keys: string[], placings: ReadonlyMap<string, Placing>): string[] {
  const teamOf = (key: string) => placings.get(key)?.team ?? key
  const reports = new Map<string, string[]>()
  for (const key of keys) {
    const under = placings.get(key)?.under
    if (under) reports.set(under, [...(reports.get(under) ?? []), key])
  }
  // Each once, even from a book whose leads go round, which the CLI never writes.
  const placed = new Set<string>()
  const below = (key: string): string[] => {
    if (placed.has(key)) return []
    placed.add(key)
    return [key, ...(reports.get(key) ?? []).flatMap(below)]
  }
  const order = [...new Set(keys.map(teamOf))].flatMap(below)
  return [...order.filter(k => keys.includes(k)), ...keys.filter(k => !placed.has(k))]
}

/** The agents of each lane, in the lanes' order, with the roles they took: what `teams` places. */
export function membersOf(
  byLane: Readonly<Record<Lane, Placed[]>>,
  roleFor: (placed: Placed) => RoleOf | undefined,
): Member[] {
  return LANES.flatMap(lane =>
    byLane[lane].map(p => {
      const role = roleFor(p)
      return { key: placedKey(p), machine: p.session.mid, lane, ...(role ? { role } : {}) }
    }),
  )
}

/** A team as listed: its lead, unless that stays elsewhere for now, and the others in it. */
export type TeamBlock<T> = { team: string; lead?: T; members: T[] }

/** `list` cut where its teams change, each of it known by `keyOf`. */
export function teamBlocks<T>(
  list: T[],
  keyOf: (item: T) => string,
  placings: ReadonlyMap<string, Placing>,
): TeamBlock<T>[] {
  const cut: TeamBlock<T>[] = []
  for (const p of list) {
    const placing = placings.get(keyOf(p))
    const team = placing?.team ?? keyOf(p)
    const last = cut.at(-1)
    const block: TeamBlock<T> = last?.team === team ? last : { team, members: [] }
    if (block !== last) cut.push(block)
    if (placing?.depth) block.members.push(p)
    else block.lead = p
  }
  return cut
}

/** The first line a new agent gets from the phone: to name itself, as `name` if given, and to join
 * `lead`'s team if given. */
export const nameYourself = (name?: string, lead?: string) =>
  `Name yourself${name ? ` ${name}` : ''}${lead ? ` and join ${lead}` : ''}, as isbell-tools says.`

/** Work handed to a role from the phone. */
export const newTask = (text: string, skills?: readonly string[]) =>
  [
    `New task: ${text.trim()}`,
    formatSkillDirective(skills ?? []),
    'Take it as isbell-tools says under "Take work from the user".',
  ]
    .filter(Boolean)
    .join('\n\n')
