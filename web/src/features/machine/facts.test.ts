import { expect, test } from 'vitest'
import type { Key, T } from '../../core/i18n'
import { messages } from '../../locales'
import type { MachineEntry } from '../../model/space'
import type { System } from '../../model/system'
import { aboutFacts, gauges } from './facts'

const t: T = Object.assign(
  (key: Key, vars: Record<string, string | number> = {}) =>
    messages.zh[key].replace(/\{(\w+)\}/g, (m, name: string) => String(vars[name] ?? m)),
  { has: (key: string): key is Key => key in messages.zh, locale: 'zh-CN' },
)

const GB = 1024 ** 3
const SYS: System = {
  os: 'macOS 27.3',
  uptimeSecs: 7 * 86_400,
  cpu: { brand: 'Apple M2 Pro', cores: 10, threads: 10, arch: 'arm64', usage: 17.6 },
  load: { one: 3.12, five: 2.8, fifteen: 2.55 },
  memory: { total: 32 * GB, used: 26 * GB, swapTotal: 5 * GB, swapUsed: 4.5 * GB },
  disk: { mount: '/', total: 930 * GB, free: 186 * GB },
}
const ENTRY = {
  online: true,
  state: {
    machine: { id: 'm', name: 'Mac', hostname: 'mac.local', os: 'macos', version: '0.23.0' },
    herdr: { status: 'ready', version: '0.9.5' },
  },
} as MachineEntry

const rows = (sys?: System) => aboutFacts(t, ENTRY, sys).map(({ label, value }) => `${label} ${value}`)

test('the gauges say how full the CPU, the memory and the disk are', () => {
  expect(gauges(t, SYS)).toEqual([
    { label: 'CPU', percent: 18, text: '18%' },
    { label: '内存', percent: 81, text: '26 GB / 32 GB' },
    { label: '磁盘', percent: 80, text: '剩 186 GB' },
  ])
})

test('the gauges stand empty before the first reading, and go without a disk not offered', () => {
  expect(gauges(t, undefined).map(g => `${g.label} ${g.percent} ${g.text}`)).toEqual([
    'CPU 0 —',
    '内存 0 —',
    '磁盘 0 —',
  ])
  expect(gauges(t, { ...SYS, disk: null }).map(g => g.label)).toEqual(['CPU', '内存'])
})

test('More keeps what the gauges leave out', () => {
  expect(rows(SYS)).toEqual([
    '主机名 mac.local',
    '系统 macOS 27.3',
    '处理器 Apple M2 Pro · 10 核 · arm64',
    '已运行 7天',
    'isbell 0.23.0',
    'herdr 0.9.5',
    '负载 3.12 / 2.80 / 2.55',
    '交换区 已用 4.5 GB / 5.0 GB',
    '磁盘 可用 186 GB / 930 GB',
  ])
})

test('a machine not read says only what its state holds, and one without swap or load leaves them out', () => {
  expect(rows()).toEqual(['主机名 mac.local', '系统 macos', 'isbell 0.23.0', 'herdr 0.9.5'])
  const bare = { ...SYS, load: null, disk: null, memory: { ...SYS.memory, swapTotal: 0, swapUsed: 0 } }
  expect(rows(bare).map(row => row.split(' ')[0])).toEqual([
    '主机名',
    '系统',
    '处理器',
    '已运行',
    'isbell',
    'herdr',
  ])
})
