import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  applyPrefixSuggestion,
  highlightHtml,
  matchFields,
  matches,
  matchSingleTerm,
  parseQuery,
} from './search-engine.js'
import {
  filterTerminalContainers,
  filterTerminalHosts,
  highlightSegments,
  searchCluster,
} from './search-helpers.ts'

const sampleServers = [
  {
    id: 'srv-sk-hk',
    name: '司空香港',
    ip: '198.51.100.10',
    port: 22,
    username: 'root',
    mode: 'agent',
    region: '香港 · BGP',
    provider: 'SiKong Cloud',
    expireDate: '2026-12-31',
    tag: '香港',
    osLabel: 'Debian 12',
    status: 'online',
    containerCount: 2,
    runningCount: 2,
  },
  {
    id: 'srv-home-nas',
    name: '家里nas',
    ip: '192.168.10.8',
    port: 2222,
    username: 'admin',
    mode: 'agent',
    region: '内网 · 杭州',
    provider: 'Local',
    expireDate: '',
    tag: '家宽',
    osLabel: 'Ubuntu 24.04',
    status: 'online',
    containerCount: 1,
    runningCount: 1,
  },
  {
    id: 'srv-mwg',
    name: '美西瓦工GIA',
    ip: '203.0.113.21',
    port: 22,
    username: 'root',
    mode: 'ssh',
    region: '洛杉矶 · CN2 GIA',
    provider: 'Bandwagon',
    expireDate: '2026-10-01',
    tag: '美西',
    status: 'ssh-only',
    containerCount: 0,
  },
  {
    id: 'srv-zd-hk',
    name: '振刀香港',
    ip: '198.51.100.33',
    port: 22,
    username: 'root',
    mode: 'agent',
    region: '香港 · CMI',
    provider: 'ZhenDao',
    expireDate: '2026-11-11',
    tag: '香港',
    status: 'offline',
    containerCount: 0,
  },
  {
    id: 'srv-node-7',
    name: '回归节点 7',
    ip: 'node-7.e2e.example.invalid',
    port: 22,
    username: 'root',
    mode: 'agent',
    region: '测试区 1',
    provider: 'Test',
    expireDate: '',
    status: 'online',
  },
  {
    id: 'srv-node-17',
    name: '回归节点 17',
    ip: 'node-17.e2e.example.invalid',
    port: 22,
    username: 'root',
    mode: 'agent',
    region: '测试区 2',
    provider: 'Test',
    expireDate: '',
    status: 'online',
  },
]

const sampleContainers = [
  {
    id: 'c-npm',
    serverId: 'srv-sk-hk',
    name: 'nginx-proxy-manager',
    image: 'jc21/nginx-proxy-manager:2.11',
    status: 'running',
    exitCode: 0,
    ports: ['80->80/tcp', '443->443/tcp'],
    project: 'edge',
    env: [],
    mounts: [],
    createdAt: '2026-12-20T00:00:00Z',
  },
  {
    id: 'c-redis',
    serverId: 'srv-sk-hk',
    name: 'redis-cache-hk',
    image: 'redis:7.2-alpine',
    status: 'running',
    exitCode: 0,
    ports: ['6379/tcp'],
    env: [],
    mounts: [],
    createdAt: '2026-12-20T00:00:00Z',
  },
  {
    id: 'c-jellyfin',
    serverId: 'srv-home-nas',
    name: 'jellyfin-media',
    image: 'jellyfin/jellyfin:latest',
    status: 'stopped',
    exitCode: 0,
    ports: ['8096->8096/tcp'],
    env: [],
    mounts: [],
    createdAt: '2026-12-20T00:00:00Z',
  },
]

const sampleNotes = [
  {
    id: 'n-sk-1',
    serverId: 'srv-sk-hk',
    title: '司空香港反代证书与端口清单',
    content: 'NPM 后台管理入口与 TLS 续签说明',
    category: '运维',
    pinned: true,
    version: 1,
    updatedAt: '2026-12-20T00:00:00Z',
  },
  {
    id: 'n-nas-1',
    serverId: 'srv-home-nas',
    title: '家里NAS Root 密码备忘',
    content: '内网存储盘阵列挂载与备份脚本',
    category: '密码',
    pinned: false,
    version: 1,
    updatedAt: '2026-12-20T00:00:00Z',
  },
]

describe('search-engine pinyin & fuzzy parity', () => {
  it('matches full pinyin, initials, mixed pinyin, skip initials, and fuzzy syllables', () => {
    assert.ok(matchSingleTerm('司空香港', 'skxg'))
    assert.ok(matchSingleTerm('司空香港', 'sikongxianggang'))
    assert.ok(matchSingleTerm('司空香港', 'sikongxg'))
    assert.ok(matchSingleTerm('家里nas', 'jia'))
    assert.ok(matchSingleTerm('家里nas', 'jialinas'))
    assert.ok(matchSingleTerm('家里nas', 'jlns'))
    assert.ok(matchSingleTerm('美西瓦工GIA', 'mwg'))
    // 平翘舌模糊音 z/zh
    assert.ok(matchSingleTerm('振刀香港', 'zendaoxg'))
    // 英文与无点号 IP 缩写模糊匹配
    assert.ok(matchSingleTerm('nginx-proxy-manager', 'npm'))
    assert.ok(matchSingleTerm('198.51.100.10', '198100'))
  })

  it('prevents false subsequence collisions on dotted hostnames and IP addresses', () => {
    assert.ok(matches('node-7.e2e.example.invalid', 'node-7.e2e.example.invalid'))
    assert.equal(matches('node-7.e2e.example.invalid', 'node-17.e2e.example.invalid'), false)
    assert.ok(matches('10.0.0.2', '10.0.0.2'))
    assert.equal(matches('10.0.0.2', '10.0.0.12'), false)
    assert.ok(matches('198.51.100.10', '198.51.100.10'))
    assert.equal(matches('198.51.100.2', '198.51.100.12'), false)
    assert.ok(matches('198.51.100.1', '198.51.100.11'))
  })

  it('parses @ module prefixes, combos, and suggestions without misparsing user@host', () => {
    const combo = parseQuery('@s-d jia')
    assert.deepEqual(combo.modules, ['ssh', 'docker'])
    assert.equal(combo.text, 'jia')
    assert.equal(combo.hasPrefix, true)
    assert.equal(combo.isTypingPrefix, false)

    const typing = parseQuery('@s')
    assert.equal(typing.isTypingPrefix, true)
    assert.ok(typing.suggestions.some((s) => s.prefix === '@ssh'))
    assert.ok(typing.suggestions.some((s) => s.prefix === '@ssh-docker'))
    assert.equal(applyPrefixSuggestion('@s', '@ssh '), '@ssh ')

    const sshAddr = parseQuery('ssh root@198.51.100.10')
    assert.equal(sshAddr.hasPrefix, false)
    assert.deepEqual(sshAddr.modules, [])
  })

  it('produces matching <mark> highlight html and React highlight segments', () => {
    assert.equal(highlightHtml('司空香港', 'skxg'), '<mark>司空香港</mark>')
    assert.deepEqual(highlightSegments('司空香港', 'skxg'), [{ text: '司空香港', mark: true }])
    assert.deepEqual(highlightSegments('家里nas', 'jia'), [
      { text: '家', mark: true },
      { text: '里nas', mark: false },
    ])
    assert.deepEqual(highlightSegments('nginx-proxy-manager', 'npm'), [
      { text: 'n', mark: true },
      { text: 'ginx-', mark: false },
      { text: 'p', mark: true },
      { text: 'roxy-', mark: false },
      { text: 'm', mark: true },
      { text: 'anager', mark: false },
    ])
  })
})

describe('mobile & desktop cluster cross-entity pinyin search', () => {
  it('matches host + its Docker containers + its notes when searching skxg', () => {
    const res = searchCluster('skxg', {
      servers: sampleServers,
      containers: sampleContainers,
      notes: sampleNotes,
    })
    assert.deepEqual(res.servers.map((s) => s.id), ['srv-sk-hk'])
    assert.deepEqual(
      res.containers.map((c) => c.container.id),
      ['c-npm', 'c-redis'],
    )
    assert.deepEqual(
      res.notes.map((n) => n.note.id),
      ['n-sk-1'],
    )
  })

  it('respects @docker, @note, and @s-d module prefixes across entities', () => {
    const onlyDocker = searchCluster('@docker npm', {
      servers: sampleServers,
      containers: sampleContainers,
      notes: sampleNotes,
    })
    assert.equal(onlyDocker.servers.length, 0)
    assert.deepEqual(
      onlyDocker.containers.map((c) => c.container.id),
      ['c-npm'],
    )
    assert.equal(onlyDocker.notes.length, 0)

    const onlyNotes = searchCluster('@note mima', {
      servers: sampleServers,
      containers: sampleContainers,
      notes: sampleNotes,
    })
    assert.equal(onlyNotes.servers.length, 0)
    assert.equal(onlyNotes.containers.length, 0)
    assert.deepEqual(
      onlyNotes.notes.map((n) => n.note.id),
      ['n-nas-1'],
    )

    const sshDocker = searchCluster('@s-d', {
      servers: sampleServers,
      containers: sampleContainers,
      notes: sampleNotes,
    })
    assert.deepEqual(
      sshDocker.servers.map((s) => s.id),
      ['srv-sk-hk', 'srv-home-nas'],
    )
    assert.equal(sshDocker.containers.length, 3)
    assert.equal(sshDocker.notes.length, 0)
  })

  it('filters host picker exact hostname without matching node-17', () => {
    const res = searchCluster('node-7.e2e.example.invalid', {
      servers: sampleServers,
      containers: [],
      notes: [],
    })
    assert.deepEqual(res.servers.map((s) => s.id), ['srv-node-7'])
  })
})

describe('mobile & desktop terminal pinyin search', () => {
  it('filters SSH hosts by pinyin, @s-d combo, and explicit ssh command', () => {
    const dockerHostIds = new Set(['srv-sk-hk', 'srv-home-nas'])
    assert.deepEqual(
      filterTerminalHosts(sampleServers, 'jialinas', dockerHostIds).map((s) => s.id),
      ['srv-home-nas'],
    )
    assert.deepEqual(
      filterTerminalHosts(sampleServers, '@s-d xg', dockerHostIds).map((s) => s.id),
      ['srv-sk-hk'],
    )
    assert.deepEqual(
      filterTerminalHosts(sampleServers, 'ssh admin@192.168.10.8 -p 2222', dockerHostIds).map(
        (s) => s.id,
      ),
      ['srv-home-nas'],
    )
  })

  it('filters terminal containers by host pinyin and container name', () => {
    const entries = sampleContainers.map((item) => ({
      item,
      host: sampleServers.find((s) => s.id === item.serverId),
    }))
    assert.deepEqual(
      filterTerminalContainers(entries, 'skxg').map((e) => e.item.id),
      ['c-npm', 'c-redis'],
    )
    assert.deepEqual(
      filterTerminalContainers(entries, 'jialinas').map((e) => e.item.id),
      ['c-jellyfin'],
    )
  })
})

describe('mobile account & personal settings pinyin search', () => {
  it('matches Chinese personal/security/sync setting items via full pinyin and initials', () => {
    assert.ok(matches('yx', '邮箱', 'email', 'ops@example.invalid'))
    assert.ok(matches('youxiang', '邮箱', 'email', 'ops@example.invalid'))
    assert.ok(matches('lb', '两步验证', '2FA'))
    assert.ok(matches('liangbu', '两步验证', '2FA'))
    assert.ok(matches('sm', '扫描登录', '扫码登录 二维码'))
    assert.ok(matches('saoma', '扫描登录', '扫码登录 二维码'))
    assert.ok(matches('mm', '辰林账号密码', '修改密码'))
    assert.ok(matches('tongbu', '账号与主机同步 云同步'))
    assert.equal(matches('youxiang', '电话', '手机号', '未设置'), false)
    assert.ok(matchFields('aqm', [{ text: '安全码', weight: 1.4 }]))
  })
})
