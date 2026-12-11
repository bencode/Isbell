import { expect, test } from 'vitest'
import {
  evaluateAgentHook,
  evaluateSkill,
  HOOK_SPEC,
  type HookSpec,
  parseHookScript,
  SKILL_INSTALL_COMMAND,
  SKILL_UPDATE_COMMAND,
} from './setup-check'

const SPEC: HookSpec = {
  version: 7,
  events: ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PermissionRequest', 'PostToolUse', 'Stop'],
  agyEvents: ['SessionStart', 'PreInvocation', 'Stop'],
}

test('build-time HOOK_SPEC reads version and events from integrations/agent-hook.sh', () => {
  expect(HOOK_SPEC.version).toBeGreaterThanOrEqual(7)
  expect(HOOK_SPEC.events).toContain('UserPromptSubmit')
  expect(HOOK_SPEC.agyEvents).toEqual(['SessionStart', 'PreInvocation', 'Stop'])
})

test('parseHookScript distinguishes missing, unreadable, outdated, and current', () => {
  expect(parseHookScript(null, SPEC)).toEqual({ state: 'missing' })
  expect(parseHookScript('#!/bin/sh\necho hi\n', SPEC)).toEqual({ state: 'unreadable' })
  expect(parseHookScript('#!/bin/sh\nISBELL_HOOK_VERSION=6\n', SPEC)).toEqual({
    state: 'outdated',
    version: 6,
    latest: 7,
  })
  expect(parseHookScript('#!/bin/sh\nISBELL_HOOK_VERSION=7\n', SPEC)).toEqual({
    state: 'current',
    version: 7,
  })
})

test('claude and codex hook detection checks all events and avoids curl when script is current', () => {
  const currentScript = { state: 'current' as const, version: 7 }
  const fullHooks = Object.fromEntries(
    SPEC.events.map(e => [
      e,
      [{ hooks: [{ type: 'command', command: "sh '/u/.isbell/hooks/agent-hook.sh' report claude" }] }],
    ]),
  )

  expect(
    evaluateAgentHook('claude', currentScript, JSON.stringify({ hooks: fullHooks }), false, SPEC),
  ).toEqual({
    agent: 'claude',
    hook: { state: 'current' },
    herdrMissing: false,
  })

  // Missing script + missing config fetches hook first.
  const missingBoth = evaluateAgentHook('codex', { state: 'missing' }, null, false, SPEC)
  expect(missingBoth.hook).toEqual({ state: 'missing' })
  expect(missingBoth.command).toContain('curl -fsSL https://isbell.fmap.dev/agent-hook.sh')
  expect(missingBoth.command).toContain('install codex')

  // Partial event registration marks outdated with missingEvents.
  const partial = { ...fullHooks }
  delete partial.Stop
  const res = evaluateAgentHook('claude', currentScript, JSON.stringify({ hooks: partial }), false, SPEC)
  expect(res.hook).toEqual({ state: 'outdated', scriptOutdated: false, missingEvents: ['Stop'] })
  expect(res.command).toBe('sh ~/.isbell/hooks/agent-hook.sh install claude')

  // Config registered but script missing marks outdated with scriptOutdated and fetches hook.
  const missingScript = evaluateAgentHook(
    'claude',
    { state: 'missing' },
    JSON.stringify({ hooks: fullHooks }),
    false,
    SPEC,
  )
  expect(missingScript.hook).toEqual({ state: 'outdated', scriptOutdated: true, missingEvents: [] })
  expect(missingScript.command).toContain('curl -fsSL https://isbell.fmap.dev/agent-hook.sh')

  // Malformed JSON reports unreadable without suggesting an overwrite command.
  expect(evaluateAgentHook('claude', currentScript, '{bad', false, SPEC)).toEqual({
    agent: 'claude',
    hook: { state: 'unreadable' },
    herdrMissing: false,
  })
})

test('agy hook detection checks isbell top-level key and combines herdr antigravity-cli install', () => {
  const currentScript = { state: 'current' as const, version: 7 }
  const fullAgy = {
    isbell: Object.fromEntries(
      SPEC.agyEvents.map(e => [
        e,
        [{ type: 'command', command: "sh '/u/.isbell/hooks/agent-hook.sh' report agy" }],
      ]),
    ),
  }

  expect(evaluateAgentHook('agy', currentScript, JSON.stringify(fullAgy), true, SPEC)).toEqual({
    agent: 'agy',
    hook: { state: 'current' },
    herdrMissing: false,
  })

  // Hook installed, only herdr integration missing.
  expect(evaluateAgentHook('agy', currentScript, JSON.stringify(fullAgy), false, SPEC)).toEqual({
    agent: 'agy',
    hook: { state: 'current' },
    herdrMissing: true,
    command: 'herdr integration install antigravity-cli',
  })

  // Both hook and herdr integration missing with current script (as on bencodes-Mac-mini).
  const missing = evaluateAgentHook('agy', currentScript, null, false, SPEC)
  expect(missing.hook).toEqual({ state: 'missing' })
  expect(missing.herdrMissing).toBe(true)
  expect(missing.command).toBe(
    'sh ~/.isbell/hooks/agent-hook.sh install agy && herdr integration install antigravity-cli',
  )
})

test('pi hook detection checks extension file existence, script version, and herdr pi integration', () => {
  const currentScript = { state: 'current' as const, version: 7 }
  const oldScript = { state: 'outdated' as const, version: 6, latest: 7 }

  expect(evaluateAgentHook('pi', currentScript, '// ext', true, SPEC)).toEqual({
    agent: 'pi',
    hook: { state: 'current' },
    herdrMissing: false,
  })
  expect(evaluateAgentHook('pi', oldScript, '// ext', true, SPEC)).toEqual({
    agent: 'pi',
    hook: { state: 'outdated', scriptOutdated: true, missingEvents: [] },
    herdrMissing: false,
    command:
      'curl -fsSL https://isbell.fmap.dev/agent-hook.sh -o /tmp/agent-hook.sh && sh /tmp/agent-hook.sh install pi',
  })
  expect(evaluateAgentHook('pi', currentScript, null, false, SPEC)).toEqual({
    agent: 'pi',
    hook: { state: 'missing' },
    herdrMissing: true,
    command: 'sh ~/.isbell/hooks/agent-hook.sh install pi && herdr integration install pi',
  })
})

test('evaluateSkill compares against installed machine version and respects local git checkouts', () => {
  expect(evaluateSkill('0.14.0\n', true, '0.14.0')).toEqual({ state: 'current', version: '0.14.0' })
  expect(evaluateSkill('0.13.1\n', true, '0.14.0')).toEqual({
    state: 'outdated',
    version: '0.13.1',
    latest: '0.14.0',
    command: SKILL_UPDATE_COMMAND,
  })
  // Machine itself is on 0.13.1: update.sh would no-op, so skill is current until isbell upgrades.
  expect(evaluateSkill('0.13.1\n', true, '0.13.1')).toEqual({ state: 'current', version: '0.13.1' })
  // Git checkout (no VERSION file, SKILL.md present).
  expect(evaluateSkill(null, true, '0.14.0')).toEqual({ state: 'checkout' })
  // Not installed.
  expect(evaluateSkill(null, false, '0.14.0')).toEqual({
    state: 'missing',
    command: SKILL_INSTALL_COMMAND,
  })
})
