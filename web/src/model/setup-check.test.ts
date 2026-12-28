import { expect, test } from 'vitest'
import {
  evaluateAgentHook,
  evaluateSkill,
  HOOK_SPEC,
  type HookSpec,
  hookNeedsWork,
  hookScriptOf,
  parseHookScript,
  SKILL_INSTALL_COMMAND,
  SKILL_INSTALL_COMMAND_WINDOWS,
  SKILL_UPDATE_COMMAND,
  SKILL_UPDATE_COMMAND_WINDOWS,
} from './setup-check'

const SH = hookScriptOf(false)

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
  expect(parseHookScript(null, SH, SPEC)).toEqual({ state: 'missing' })
  expect(parseHookScript('#!/bin/sh\necho hi\n', SH, SPEC)).toEqual({ state: 'unreadable' })
  expect(parseHookScript('#!/bin/sh\nISBELL_HOOK_VERSION=6\n', SH, SPEC)).toEqual({
    state: 'outdated',
    version: 6,
    latest: 7,
  })
  expect(parseHookScript('#!/bin/sh\nISBELL_HOOK_VERSION=7\n', SH, SPEC)).toEqual({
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
    evaluateAgentHook('claude', currentScript, JSON.stringify({ hooks: fullHooks }), false, SH, SPEC),
  ).toEqual({
    agent: 'claude',
    hook: { state: 'current' },
    herdrMissing: false,
  })

  // Missing script + missing config fetches hook first.
  const missingBoth = evaluateAgentHook('codex', { state: 'missing' }, null, false, SH, SPEC)
  expect(missingBoth.hook).toEqual({ state: 'missing' })
  expect(missingBoth.command).toContain('curl -fsSL https://isbell.fmap.cn/agent-hook.sh')
  expect(missingBoth.command).toContain('install codex')

  // Partial event registration marks outdated with missingEvents.
  const partial = { ...fullHooks }
  delete partial.Stop
  const res = evaluateAgentHook('claude', currentScript, JSON.stringify({ hooks: partial }), false, SH, SPEC)
  expect(res.hook).toEqual({ state: 'outdated', scriptOutdated: false, missingEvents: ['Stop'] })
  expect(res.command).toBe('sh ~/.isbell/hooks/agent-hook.sh install claude')

  // Config registered but script missing marks outdated with scriptOutdated and fetches hook.
  const missingScript = evaluateAgentHook(
    'claude',
    { state: 'missing' },
    JSON.stringify({ hooks: fullHooks }),
    false,
    SH,
    SPEC,
  )
  expect(missingScript.hook).toEqual({ state: 'outdated', scriptOutdated: true, missingEvents: [] })
  expect(missingScript.command).toContain('curl -fsSL https://isbell.fmap.cn/agent-hook.sh')

  // Malformed JSON reports unreadable without suggesting an overwrite command.
  expect(evaluateAgentHook('claude', currentScript, '{bad', false, SH, SPEC)).toEqual({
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

  expect(evaluateAgentHook('agy', currentScript, JSON.stringify(fullAgy), true, SH, SPEC)).toEqual({
    agent: 'agy',
    hook: { state: 'current' },
    herdrMissing: false,
  })

  // Hook installed, only herdr integration missing.
  expect(evaluateAgentHook('agy', currentScript, JSON.stringify(fullAgy), false, SH, SPEC)).toEqual({
    agent: 'agy',
    hook: { state: 'current' },
    herdrMissing: true,
    command: 'herdr integration install antigravity-cli',
  })

  // Both hook and herdr integration missing with current script (as on bencodes-Mac-mini).
  const missing = evaluateAgentHook('agy', currentScript, null, false, SH, SPEC)
  expect(missing.hook).toEqual({ state: 'missing' })
  expect(missing.herdrMissing).toBe(true)
  expect(missing.command).toBe(
    'sh ~/.isbell/hooks/agent-hook.sh install agy && herdr integration install antigravity-cli',
  )
})

test('pi hook detection checks extension file existence, script version, and herdr pi integration', () => {
  const currentScript = { state: 'current' as const, version: 7 }
  const oldScript = { state: 'outdated' as const, version: 6, latest: 7 }

  expect(evaluateAgentHook('pi', currentScript, '// ext', true, SH, SPEC)).toEqual({
    agent: 'pi',
    hook: { state: 'current' },
    herdrMissing: false,
  })
  expect(evaluateAgentHook('pi', oldScript, '// ext', true, SH, SPEC)).toEqual({
    agent: 'pi',
    hook: { state: 'outdated', scriptOutdated: true, missingEvents: [] },
    herdrMissing: false,
    command:
      'curl -fsSL https://isbell.fmap.cn/agent-hook.sh -o /tmp/agent-hook.sh && sh /tmp/agent-hook.sh install pi',
  })
  expect(evaluateAgentHook('pi', currentScript, null, false, SH, SPEC)).toEqual({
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

test('a Windows machine is checked for agent-hook.ps1, and told PowerShell commands', () => {
  const ps = hookScriptOf(true)
  expect(ps.path).toBe('~/.isbell/hooks/agent-hook.ps1')
  expect(parseHookScript('param()\n$ISBELL_HOOK_VERSION = 7\n', ps, SPEC)).toEqual({
    state: 'current',
    version: 7,
  })
  expect(parseHookScript('$ISBELL_HOOK_VERSION = 6\n', ps, SPEC)).toEqual({
    state: 'outdated',
    version: 6,
    latest: 7,
  })
  // The sh script's line is not the ps1's.
  expect(parseHookScript('ISBELL_HOOK_VERSION=7\n', ps, SPEC)).toEqual({ state: 'unreadable' })

  const current = { state: 'current' as const, version: 7 }
  const command =
    'powershell -NoProfile -ExecutionPolicy Bypass -File "C:/Users/me/.isbell/hooks/agent-hook.ps1" report claude'
  const hooks = Object.fromEntries(SPEC.events.map(e => [e, [{ hooks: [{ type: 'command', command }] }]]))
  expect(evaluateAgentHook('claude', current, JSON.stringify({ hooks }), false, ps, SPEC).hook).toEqual({
    state: 'current',
  })
  // agent-hook.sh's registration is not the ps1's.
  expect(evaluateAgentHook('claude', current, JSON.stringify({ hooks }), false, SH, SPEC).hook).toEqual({
    state: 'missing',
  })

  const missing = evaluateAgentHook('agy', { state: 'missing' }, null, false, ps, SPEC)
  expect(missing.command).toBe(
    'irm https://isbell.fmap.cn/agent-hook.ps1 -OutFile $env:TEMP\\agent-hook.ps1; powershell -ExecutionPolicy Bypass -File $env:TEMP\\agent-hook.ps1 install agy; herdr integration install antigravity-cli',
  )
  expect(evaluateAgentHook('codex', current, null, false, ps, SPEC).command).toBe(
    'powershell -ExecutionPolicy Bypass -File $HOME\\.isbell\\hooks\\agent-hook.ps1 install codex',
  )
})

test('evaluateSkill returns PowerShell commands for Windows and keeps sh commands for Unix', () => {
  const missingWin = evaluateSkill(null, false, '0.20.1', true)
  expect(missingWin).toEqual({ state: 'missing', command: SKILL_INSTALL_COMMAND_WINDOWS })
  if (missingWin.state === 'missing') {
    expect(missingWin.command).not.toContain('&&')
    expect(missingWin.command).not.toMatch(/\b(awk|mktemp|ln)\b/)
    expect(missingWin.command).toContain('New-Item -ItemType Junction')
    expect(missingWin.command).toContain('System32\\tar.exe')
  }

  const outdatedWin = evaluateSkill('0.19.2\n', true, '0.20.1', true)
  expect(outdatedWin).toEqual({
    state: 'outdated',
    version: '0.19.2',
    latest: '0.20.1',
    command: SKILL_UPDATE_COMMAND_WINDOWS,
  })
  if (outdatedWin.state === 'outdated') {
    expect(outdatedWin.command).not.toContain('&&')
    expect(outdatedWin.command).not.toContain('update.sh')
    expect(outdatedWin.command).toContain('System32\\tar.exe')
  }

  expect(evaluateSkill(null, false, '0.20.1', false)).toEqual({
    state: 'missing',
    command: SKILL_INSTALL_COMMAND,
  })
  expect(evaluateSkill('0.19.2\n', true, '0.20.1', false)).toEqual({
    state: 'outdated',
    version: '0.19.2',
    latest: '0.20.1',
    command: SKILL_UPDATE_COMMAND,
  })
})

test('a hook needs work when it was set up and is behind, unreadable, or without its herdr part', () => {
  const hook = (state: 'current' | 'missing' | 'unreadable', herdrMissing = false) =>
    hookNeedsWork({ agent: 'pi', hook: { state }, herdrMissing })
  const outdated = { state: 'outdated' as const, scriptOutdated: true, missingEvents: [] }
  expect(hookNeedsWork({ agent: 'pi', hook: outdated, herdrMissing: false })).toBe(true)
  expect(hook('unreadable')).toBe(true)
  expect(hook('current', true)).toBe(true)
  expect(hook('current')).toBe(false)
  expect(hook('missing')).toBe(false)
  expect(hook('missing', true)).toBe(false)
})
