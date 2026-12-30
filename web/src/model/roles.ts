// The roles agents took on a machine (`isbell role`, crates/isbell/src/book/roles.rs): a name a
// session takes, kept with the sessions that took it and the role it reports to. Read only here.

import type { Run } from './herdr'
import { type Placed, placedKey } from './projects'
import { formatSkillDirective } from './skills'
import type { MachineEntry } from './space'
import { knowsRoles } from './state'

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

/** For each machine whose gateway puts no role on its agents (before 0.17), the role each pane's
 * session took, as its book has it, by machine id and pane id: how the page told roles before. */
export function bookRoles(
  machines: MachineEntry[],
  runs: Readonly<Record<string, Record<string, Run>>>,
  books: Readonly<Record<string, Roles>>,
): Record<string, Record<string, string>> {
  return Object.fromEntries(
    machines
      .filter(m => !knowsRoles(m.state))
      .flatMap(({ state }) => {
        const mid = state.machine.id
        const book = books[mid]
        if (!book) return []
        const panes = Object.entries(runs[mid] ?? {}).flatMap(([pane, run]) => {
          const role = roleOf(book, run)
          return role ? [[pane, role.name] as const] : []
        })
        return [[mid, Object.fromEntries(panes)] as const]
      }),
  )
}

/** The role of the name an agent's pane shows (`Session.role`), with its lead from the book. */
export function roleNamed(book: Roles | undefined, name: string): RoleOf {
  const role = book?.roles.find(r => r.name.toLowerCase() === name.toLowerCase())
  const lead = book && role && named(book, role).lead
  return lead === undefined ? { name } : { name, lead }
}

/** How an agent stands, the most urgent first. */
export const LANES = ['asking', 'running', 'finished', 'standing'] as const
export type Lane = (typeof LANES)[number]

/** A running agent, by its key, on the machine whose book its role is in. */
export type Member = { key: string; machine: string; lane: Lane; role?: RoleOf }

/** Where an agent goes: its team (by its lead's key), set in under the lead or
 * not, the agent it reports to in the team, and, where that is not the team's lead, its squad: the
 * one right under the lead that it is below, however far. */
export type Placing = { key: string; team: string; depth: 0 | 1; under?: string; squad?: string }

/** A role is a name in one machine's book, whatever its case. */
export const roleKey = (machine: string, name: string) => `${machine}\n${name.toLowerCase()}`

/** A role no agent runs, with the session that took it last: not listed with the agents, but one
 * to name to an agent (`@` in the chat). */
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
export function oneEach<M extends Omit<Member, 'lane'>>(members: M[]): M[] {
  const seen = new Set<string>()
  return members.filter(m => {
    if (!m.role) return true
    const key = roleKey(m.machine, m.role.name)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/** The keys of `kept` in the order of `opened`. A role run by more than one agent goes where the first
 * of them is, whichever of them `kept` has, so that how they stand does not move it. */
export function openedKeys(opened: Omit<Member, 'lane'>[], kept: Member[]): string[] {
  const keptAs = new Map(
    kept.flatMap(m => (m.role ? [[roleKey(m.machine, m.role.name), m.key] as const] : [])),
  )
  return oneEach(opened).map(m => (m.role && keptAs.get(roleKey(m.machine, m.role.name))) || m.key)
}

/** As Jun has them: an agent comes with the one it reports to, directly or through others, as a
 * team. The one at the top leads; the others are set in one level.
 * One whose lead is not among `members` comes alone. Each machine keeps its own roles, so a team is
 * all on one machine. */
export function teams(members: Member[]): Placing[] {
  // A role is one member at most, so its name finds that member.
  const running = new Map(
    members.flatMap(m => (m.role ? [[roleKey(m.machine, m.role.name), m] as const] : [])),
  )
  const leadOf = (m: Member) => (m.role?.lead ? running.get(roleKey(m.machine, m.role.lead)) : undefined)
  /** The keys from `m` up to the top. */
  const wayUp = (m: Member) => {
    const way = new Set([m.key])
    for (let up = leadOf(m); up && !way.has(up.key); up = leadOf(up)) way.add(up.key)
    return [...way]
  }
  return members.map(m => {
    const way = wayUp(m)
    const [team = m.key, squad] = way.reverse()
    if (team === m.key) return { key: m.key, team, depth: 0 }
    const under = leadOf(m)?.key ?? team
    return { key: m.key, team, depth: 1, under, ...(squad && squad !== m.key ? { squad } : {}) }
  })
}

/** `keys`, in their order, with each team together where its lead is: the lead, then each one after
 * the one it reports to. */
export function listOrder(keys: string[], placings: ReadonlyMap<string, Placing>): string[] {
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
  const order = keys.filter(key => !placings.get(key)?.depth).flatMap(below)
  return [...order, ...keys.filter(key => !placed.has(key))]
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

/** A team as listed: its lead, unless its leads go round, and the others in it. */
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

/** A team's `members`, in their order, cut into squads: one right under the lead with those below it, or
 * alone; without that one listed, each below it alone. */
export function squadsOf(members: string[], placings: ReadonlyMap<string, Placing>): string[][] {
  const cut: string[][] = []
  for (const key of members) {
    const last = cut.at(-1)
    if (last && placings.get(key)?.squad === last[0]) last.push(key)
    else cut.push([key])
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
