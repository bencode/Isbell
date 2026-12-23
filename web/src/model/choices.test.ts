import { describe, expect, test } from 'vitest'
import {
  buildCandidates,
  type Choice,
  choiceScopeKey,
  choicesFingerprint,
  effectiveChoices,
  extractChoicePromptSkills,
  filterTargets,
  groupTargets,
  messageChoicePrompt,
  parseChoices,
  pickTarget,
  resolveChoiceSkills,
  type TargetCandidate,
  taskChoicePrompt,
  taskWorkPrompt,
} from './choices'
import type { Task } from './goals'
import type { Message } from './messages'
import type { Placed, Project, Session } from './projects'
import { type Roles, roleKey } from './roles'

const project = (mid: string, path: string): Project => ({
  key: `${mid}:${path}`,
  mid,
  machine: mid,
  online: true,
  path,
  display: path,
  name: path.split('/').pop() ?? path,
  configured: true,
  sessions: [],
  shells: [],
})

const candidate = (
  mid: string,
  paneId: string,
  opts: {
    role?: string
    lead?: string
    isLead?: boolean
    status?: Session['status']
    path?: string
    run?: { agent: string; id: string }
  } = {},
): TargetCandidate => {
  const proj = project(mid, opts.path ?? '/w/app')
  const session: Session = {
    mid,
    paneId,
    name: opts.role ?? paneId,
    kind: opts.run?.agent ?? 'claude',
    status: opts.status ?? 'done',
    statusSince: 1,
    unread: false,
    cwd: proj.path,
    nth: 0,
  }
  const placed: Placed = { session, project: proj }
  return {
    key: opts.role ? roleKey(mid, opts.role) : `${mid}:${paneId}`,
    label: opts.role ?? paneId,
    placed,
    isLead: opts.isLead ?? false,
    ...(opts.role ? { role: opts.lead ? { name: opts.role, lead: opts.lead } : { name: opts.role } } : {}),
    ...(opts.run ? { run: opts.run } : {}),
  }
}

const makeTask = (extra: Partial<Task> = {}): Task => ({
  id: 8,
  goal: 1,
  title: 'Ship choices',
  state: 'todo',
  createdAt: 1,
  sessions: [],
  choices: [],
  detailed: true,
  ...extra,
})

const makeMessage = (extra: Partial<Message> = {}): Message => ({
  id: 12,
  time: 1,
  kind: 'ask',
  title: 'Approve plan?',
  replies: [],
  choices: [],
  ...extra,
})

describe('parseChoices', () => {
  test('reads undefined as empty and valid choices with or without prompt', () => {
    expect(parseChoices(undefined)).toEqual([])
    expect(parseChoices([{ label: 'Go' }, { label: 'Plan', prompt: 'Write a design' }])).toEqual([
      { label: 'Go' },
      { label: 'Plan', prompt: 'Write a design' },
    ])
  })

  test.each([
    ['not an array', 'Go'],
    ['missing label', [{ prompt: 'x' }]],
    ['non-string prompt', [{ label: 'Go', prompt: 42 }]],
  ])('rejects %s', (_, raw) => {
    expect(parseChoices(raw)).toBeUndefined()
  })
})

describe('effectiveChoices', () => {
  const c: Choice = { label: 'Proceed' }

  test('delegates task-linked messages to the open task (SSOT)', () => {
    const task = makeTask({ id: 8, choices: [c] })
    const msg = makeMessage({ task: 8, choices: [{ label: 'Stale' }] })
    expect(effectiveChoices(msg, [task])).toEqual({ source: 'task', task, choices: [c] })
  })

  test('returns none for done/info task-linked messages or ended tasks', () => {
    const openTask = makeTask({ id: 8, choices: [c] })
    expect(effectiveChoices(makeMessage({ task: 8, kind: 'done' }), [openTask])).toEqual({
      source: 'none',
      choices: [],
    })
    expect(effectiveChoices(makeMessage({ task: 8, kind: 'info' }), [openTask])).toEqual({
      source: 'none',
      choices: [],
    })
    const doneTask = makeTask({ id: 8, state: 'done', choices: [c] })
    expect(effectiveChoices(makeMessage({ task: 8 }), [doneTask])).toEqual({
      source: 'none',
      choices: [],
    })
    expect(effectiveChoices(makeMessage({ task: 99 }), [doneTask])).toEqual({
      source: 'none',
      choices: [],
    })
  })

  test('uses standalone message choices unless the message is done', () => {
    const ask = makeMessage({ choices: [c] })
    expect(effectiveChoices(ask, [])).toEqual({ source: 'message', message: ask, choices: [c] })
    const done = makeMessage({ kind: 'done', choices: [c] })
    expect(effectiveChoices(done, [])).toEqual({ source: 'none', choices: [] })
  })
})

describe('pickTarget', () => {
  test('isolates to the same machine and skips blocked agents', () => {
    const otherMachine = candidate('m2', 'p1', { role: 'Euler', isLead: true })
    const blockedOwner = candidate('m1', 'p2', { role: 'Euler', status: 'blocked' })
    const lead = candidate('m1', 'p3', { role: 'DaVinci', isLead: true })
    const task = makeTask({ owner: 'Euler' })
    expect(pickTarget('m1', [otherMachine, blockedOwner, lead], { kind: 'task', task })?.label).toBe(
      'DaVinci',
    )
    expect(pickTarget('m1', [otherMachine, blockedOwner], { kind: 'task', task })).toBeUndefined()
  })

  test('follows 6-level task precedence: owner > latest session > project lead > lead > project > first', () => {
    const first = candidate('m1', 'p0', { path: '/w/other' })
    const inProj = candidate('m1', 'p1', { path: '/w/app' })
    const anyLead = candidate('m1', 'p2', { role: 'LeadOther', isLead: true, path: '/w/other' })
    const projLead = candidate('m1', 'p3', { role: 'LeadApp', isLead: true, path: '/w/app' })
    const recentSess = candidate('m1', 'p4', {
      role: 'Gauss',
      path: '/w/other',
      run: { agent: 'claude', id: 's2' },
    })
    const owner = candidate('m1', 'p5', { role: 'Euler', path: '/w/other' })

    const baseTask = makeTask({
      owner: 'Euler',
      project: '/w/app',
      sessions: [
        { agent: 'claude', id: 's1', dir: '/w/app', at: 1 },
        { agent: 'claude', id: 's2', dir: '/w/app', at: 2 },
      ],
    })

    expect(
      pickTarget('m1', [first, inProj, anyLead, projLead, recentSess, owner], {
        kind: 'task',
        task: baseTask,
      })?.label,
    ).toBe('Euler')
    expect(
      pickTarget('m1', [first, inProj, anyLead, projLead, recentSess], {
        kind: 'task',
        task: baseTask,
      })?.label,
    ).toBe('Gauss')
    expect(
      pickTarget('m1', [first, inProj, anyLead, projLead], { kind: 'task', task: baseTask })?.label,
    ).toBe('LeadApp')
    expect(pickTarget('m1', [first, inProj, anyLead], { kind: 'task', task: baseTask })?.label).toBe(
      'LeadOther',
    )
    expect(pickTarget('m1', [first, inProj], { kind: 'task', task: baseTask })?.label).toBe('p1')
    expect(pickTarget('m1', [first], { kind: 'task', task: baseTask })?.label).toBe('p0')
  })

  test('prefers sender session then sender role then lead for standalone messages', () => {
    const lead = candidate('m1', 'p1', { role: 'DaVinci', isLead: true })
    const byRole = candidate('m1', 'p2', { role: 'Planck', run: { agent: 'pi', id: 'other' } })
    const bySess = candidate('m1', 'p3', { role: 'Other', run: { agent: 'pi', id: 's9' } })
    const msg = makeMessage({
      from: { agent: 'pi', session: 's9', role: 'Planck', dir: '/w/app' },
    })
    expect(pickTarget('m1', [lead, byRole, bySess], { kind: 'message', message: msg })?.label).toBe('Other')
    expect(pickTarget('m1', [lead, byRole], { kind: 'message', message: msg })?.label).toBe('Planck')
    expect(pickTarget('m1', [lead], { kind: 'message', message: msg })?.label).toBe('DaVinci')
  })
})

describe('prompt builders', () => {
  test('formats task choice prompt with optional prompt and note', () => {
    const task = makeTask({ id: 8, title: 'Ship choices' })
    expect(taskChoicePrompt(task, { label: 'Plan' })).toBe(
      'Task T8 (Ship choices): Plan\n\nFollow isbell-tools under "Work on a task".',
    )
    expect(taskChoicePrompt(task, { label: 'Plan', prompt: 'Write docs' }, 'Focus on mobile')).toBe(
      'Task T8 (Ship choices): Plan\n\nWrite docs\n\nFocus on mobile\n\nFollow isbell-tools under "Work on a task".',
    )
  })

  test('formats fallback task work prompt and standalone message choice prompt', () => {
    const task = makeTask({ id: 8, title: 'Ship choices' })
    expect(taskWorkPrompt(task)).toBe(
      'Work on T8 (Ship choices)\n\nFollow isbell-tools under "Work on a task".',
    )
    expect(taskWorkPrompt(task, 'start with design')).toBe(
      'Work on T8 (Ship choices): start with design\n\nFollow isbell-tools under "Work on a task".',
    )
    expect(messageChoicePrompt({ id: 12, title: 'Approve?' }, { label: 'Yes' })).toBe(
      'Re M12 (Approve?): Yes\n\nFollow isbell-tools under "Tell the user".',
    )
    expect(messageChoicePrompt({ id: 12 }, { label: 'No', prompt: 'Hold off' }, 'tomorrow')).toBe(
      'Re M12: No\n\nHold off\n\ntomorrow\n\nFollow isbell-tools under "Tell the user".',
    )
  })

  test('appends explicit skill directive when skills are selected', () => {
    const task = makeTask({ id: 8, title: 'Ship choices' })
    expect(taskChoicePrompt(task, { label: 'Review' }, undefined, ['bcd-review'])).toBe(
      'Task T8 (Ship choices): Review\n\nUse skill: bcd-review.\n\nFollow isbell-tools under "Work on a task".',
    )
    expect(taskWorkPrompt(task, 'start', ['implementation-design', 'mermaid'])).toBe(
      'Work on T8 (Ship choices): start\n\nUse skills: implementation-design, mermaid.\n\nFollow isbell-tools under "Work on a task".',
    )
    expect(
      messageChoicePrompt({ id: 12, title: 'Approve?' }, { label: 'Yes' }, undefined, ['bcd-review']),
    ).toBe('Re M12 (Approve?): Yes\n\nUse skill: bcd-review.\n\nFollow isbell-tools under "Tell the user".')
  })

  test('strips trailing Use skill(s) directive from choice.prompt so user edits are authoritative', () => {
    const task = makeTask({ id: 12, title: 'AI course' })
    const choice = {
      label: 'Clarify scope',
      prompt: 'Ask focused questions.\nUse skills: grill-me, course-outline.',
    }
    expect(taskChoicePrompt(task, choice, undefined, [])).toBe(
      'Task T12 (AI course): Clarify scope\n\nAsk focused questions.\n\nFollow isbell-tools under "Work on a task".',
    )
    expect(taskChoicePrompt(task, choice, undefined, ['course-outline', 'impeccable'])).toBe(
      'Task T12 (AI course): Clarify scope\n\nAsk focused questions.\n\nUse skills: course-outline, impeccable.\n\nFollow isbell-tools under "Work on a task".',
    )
    expect(
      messageChoicePrompt(
        { id: 4, title: 'PR ready' },
        { label: 'Review', prompt: 'Use skill: bcd-review.' },
        undefined,
        ['bcd-review'],
      ),
    ).toBe('Re M4 (PR ready): Review\n\nUse skill: bcd-review.\n\nFollow isbell-tools under "Tell the user".')
  })
})

describe('extractChoicePromptSkills & resolveChoiceSkills', () => {
  test('extracts trailing single and plural skill directives and ignores mid-text mentions', () => {
    expect(extractChoicePromptSkills(undefined)).toEqual({ body: undefined, skills: [] })
    expect(extractChoicePromptSkills('Use skill: bcd-review.')).toEqual({
      body: undefined,
      skills: ['bcd-review'],
    })
    expect(
      extractChoicePromptSkills('Draft outline.\n\nUse skills: implementation-design, mermaid, MERMAID.'),
    ).toEqual({
      body: 'Draft outline.',
      skills: ['implementation-design', 'mermaid'],
    })
    expect(extractChoicePromptSkills('Read Use skill: foo in docs, then refactor.')).toEqual({
      body: 'Read Use skill: foo in docs, then refactor.',
      skills: [],
    })
    expect(extractChoicePromptSkills('Use skill: bcd-review before merging PR.')).toEqual({
      body: 'Use skill: bcd-review before merging PR.',
      skills: [],
    })
  })

  test('resolves against available skills, skips isbell-tools, and suppresses missing until ready', () => {
    const available = [{ name: 'grill-me' }, { name: 'course-outline' }]
    expect(resolveChoiceSkills(['GRILL-ME', 'unknown', 'isbell-tools'], available, false)).toEqual({
      valid: ['grill-me'],
      missing: [],
    })
    expect(resolveChoiceSkills(['GRILL-ME', 'unknown', 'unknown', 'isbell-tools'], available, true)).toEqual({
      valid: ['grill-me'],
      missing: ['unknown'],
    })
  })
})

describe('buildCandidates', () => {
  test('skips blocked sessions before role deduplication while preserving lead recognition', () => {
    const proj: Project = {
      ...project('m1', '/w/app'),
      sessions: [
        {
          mid: 'm1',
          paneId: 'p-blocked',
          role: 'Euler',
          name: 'euler-1',
          kind: 'claude',
          status: 'blocked',
          statusSince: 1,
          unread: false,
          cwd: '/w/app',
          nth: 0,
        },
        {
          mid: 'm1',
          paneId: 'p-free',
          role: 'Euler',
          name: 'euler-2',
          kind: 'claude',
          status: 'done',
          statusSince: 2,
          unread: false,
          cwd: '/w/app',
          nth: 1,
        },
        {
          mid: 'm1',
          paneId: 'p-lead',
          role: 'DaVinci',
          name: 'davinci',
          kind: 'claude',
          status: 'idle',
          statusSince: 3,
          unread: false,
          cwd: '/w/app',
          nth: 2,
        },
      ],
    }
    const runs = {
      m1: {
        'p-blocked': { agent: 'claude', id: 's-blocked' },
        'p-free': { agent: 'claude', id: 's-free' },
        'p-lead': { agent: 'claude', id: 's-lead' },
      },
    }
    const roles: Roles = {
      roles: [
        { id: 1, name: 'DaVinci' },
        { id: 2, name: 'Euler', lead: 1 },
      ],
      sessions: [
        { role: 1, agent: 'claude', id: 's-lead', dir: '/w', at: 1 },
        { role: 2, agent: 'claude', id: 's-blocked', dir: '/w', at: 1 },
        { role: 2, agent: 'claude', id: 's-free', dir: '/w', at: 1 },
      ],
    }
    const out = buildCandidates([proj], runs, { m1: { roles } })
    expect(out.map(c => ({ label: c.label, pane: c.placed.session.paneId, isLead: c.isLead }))).toEqual([
      { label: 'DaVinci', pane: 'p-lead', isLead: true },
      { label: 'Euler', pane: 'p-free', isLead: false },
    ])
  })

  test('still recognizes a lead when its only member session is blocked', () => {
    const proj: Project = {
      ...project('m1', '/w/app'),
      sessions: [
        {
          mid: 'm1',
          paneId: 'p-member',
          role: 'Euler',
          name: 'member',
          kind: 'claude',
          status: 'blocked',
          statusSince: 1,
          unread: false,
          cwd: '/w/app',
          nth: 3,
        },
        {
          mid: 'm1',
          paneId: 'p-lead',
          role: 'DaVinci',
          name: 'lead',
          kind: 'claude',
          status: 'idle',
          statusSince: 2,
          unread: false,
          cwd: '/w/app',
          nth: 4,
        },
      ],
    }
    const runs = {
      m1: {
        'p-member': { agent: 'claude', id: 's-member' },
        'p-lead': { agent: 'claude', id: 's-lead' },
      },
    }
    const roles: Roles = {
      roles: [
        { id: 1, name: 'DaVinci' },
        { id: 2, name: 'Euler', lead: 1 },
      ],
      sessions: [
        { role: 1, agent: 'claude', id: 's-lead', dir: '/w', at: 1 },
        { role: 2, agent: 'claude', id: 's-member', dir: '/w', at: 1 },
      ],
    }
    const out = buildCandidates([proj], runs, { m1: { roles } })
    expect(out.map(c => ({ label: c.label, isLead: c.isLead }))).toEqual([{ label: 'DaVinci', isLead: true }])
  })
})

describe('choiceScopeKey and choicesFingerprint', () => {
  test('distinguishes scopes and changes fingerprint when choices change', () => {
    expect(choiceScopeKey('m1', 'task', 5)).toBe('task:m1:5')
    expect(choiceScopeKey('m1', 'message', 5)).toBe('message:m1:5')
    const a = choicesFingerprint([{ label: 'A' }, { label: 'B' }])
    const b = choicesFingerprint([{ label: 'A' }, { label: 'B', prompt: 'detail' }])
    const empty = choicesFingerprint([])
    expect(a).not.toBe(b)
    expect(a).not.toBe(empty)
    expect(choicesFingerprint([{ label: 'A' }, { label: 'B' }])).toBe(a)
  })
})

describe('groupTargets and filterTargets', () => {
  test('places current-project team first, separates solos, and keeps machines isolated', () => {
    const mon = candidate('m1', 'p1', { role: 'Monet', isLead: true, path: '/w/isbell' })
    const mat = candidate('m1', 'p2', { role: 'Matisse', lead: 'Monet', path: '/w/isbell' })
    const cez = candidate('m1', 'p3', { role: 'Cezanne', lead: 'Monet', path: '/w/other' })
    const alpha = candidate('m1', 'p4', { role: 'Alpha', isLead: true, path: '/w/other' })
    const beta = candidate('m1', 'p5', { role: 'Beta', lead: 'Alpha', path: '/w/other' })
    const emptyLead = candidate('m1', 'p6', { role: 'SoloLead', isLead: true, path: '/w/other' })
    const orphan = candidate('m1', 'p7', { role: 'Orphan', lead: 'OfflineLead', path: '/w/other' })
    const unnamed = candidate('m1', 'p8', { path: '/w/other' })
    const otherMachineMember = candidate('m2', 'p9', { role: 'Remote', lead: 'Monet', path: '/w/isbell' })

    const groups = groupTargets(
      [alpha, beta, mon, mat, cez, emptyLead, orphan, unnamed, otherMachineMember],
      '/w/isbell',
    )

    expect(groups.teams.map(t => ({ lead: t.lead.label, here: t.isCurrentProject }))).toEqual([
      { lead: 'Monet', here: true },
      { lead: 'Alpha', here: false },
    ])
    expect(groups.teams[0]?.members.map(m => m.label)).toEqual(['Matisse', 'Cezanne'])
    expect(groups.teams[1]?.members.map(m => m.label)).toEqual(['Beta'])
    // SoloLead (0 online members), Orphan (offline lead), unnamed pane, and m2's Remote (cross-machine) all go to solo
    expect(groups.solo.map(s => s.label)).toEqual(['Orphan', 'p8', 'Remote', 'SoloLead'])
  })

  test('marks team as current-project when only a member works in currentProject', () => {
    const lead = candidate('m1', 'p1', { role: 'Monet', isLead: true, path: '/w/brain2' })
    const member = candidate('m1', 'p2', { role: 'Matisse', lead: 'Monet', path: '/w/isbell' })
    const otherLead = candidate('m1', 'p3', { role: 'Alpha', isLead: true, path: '/w/other' })
    const otherMember = candidate('m1', 'p4', { role: 'Beta', lead: 'Alpha', path: '/w/other' })
    const groups = groupTargets([otherLead, otherMember, lead, member], '/w/isbell')
    expect(groups.teams.map(t => t.lead.label)).toEqual(['Monet', 'Alpha'])
    expect(groups.teams[0]?.isCurrentProject).toBe(true)
    expect(groups.teams[1]?.isCurrentProject).toBe(false)
  })

  test('handles cyclic lead definitions without throwing or duplicating', () => {
    const a = candidate('m1', 'p1', { role: 'A', lead: 'B' })
    const b = candidate('m1', 'p2', { role: 'B', lead: 'A' })
    const groups = groupTargets([a, b])
    const all = [
      ...groups.teams.flatMap(t => [t.lead.key, ...t.members.map(m => m.key)]),
      ...groups.solo.map(s => s.key),
    ]
    expect(new Set(all).size).toBe(2)
    expect(all.length).toBe(2)
  })

  test('filterTargets matches strictly by candidate name and attaches leadLabel to members only', () => {
    const mon = candidate('m1', 'p1', { role: 'Monet', isLead: true, path: '/w/isbell' })
    const mat = candidate('m1', 'p2', { role: 'Matisse', lead: 'Monet', path: '/w/isbell' })
    const solo = candidate('m1', 'p3', { role: 'Martin', path: '/w/other' })
    const groups = groupTargets([mon, mat, solo], '/w/isbell')

    // Searching lead's name matches only the lead, NOT its members
    expect(
      filterTargets(groups, 'mon').map(h => ({
        name: h.candidate.label,
        lead: h.leadLabel,
        isTeamLead: h.isTeamLead,
      })),
    ).toEqual([{ name: 'Monet', lead: undefined, isTeamLead: true }])
    // Searching member + solo prefix attaches leadLabel only to the member and keeps solo non-lead
    expect(
      filterTargets(groups, 'ma').map(h => ({
        name: h.candidate.label,
        lead: h.leadLabel,
        isTeamLead: h.isTeamLead,
      })),
    ).toEqual([
      { name: 'Matisse', lead: 'Monet', isTeamLead: false },
      { name: 'Martin', lead: undefined, isTeamLead: false },
    ])
    // Does not match project path
    expect(filterTargets(groups, 'isbell')).toEqual([])
    expect(filterTargets(groups, '   ')).toEqual([])
  })
})
