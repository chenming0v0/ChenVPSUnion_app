import { createHash, randomBytes } from 'node:crypto'
import { once } from 'node:events'
import type { Page } from '@playwright/test'
import WebSocket from 'ws'
import { api } from './fixtures'
import type { Container, Metrics, Server } from '../src/api/types'

export const metrics: Metrics = {
  cpu: 0,
  cpuCores: 4,
  cpuModel: '测试处理器',
  mem: 34.5,
  memTotal: 8 * 1024 ** 3,
  load: 1.25,
  os: 'Linux',
  kernel: '6.12',
  uptime: 300,
  netDown: 920000,
  netUp: 102400,
  disks: [
    { mount: '/', total: 100, used: 20, pct: 20 },
    { mount: '/data', total: 200, used: 80, pct: 40 },
  ],
}

export async function agent(page: Page, host: Server) {
  const { installCommand } = await api<{ installCommand: string }>(
    page.request,
    `/servers/${host.id}/enrollment`,
    {},
  )
  const key = randomBytes(32).toString('base64url')
  await api(page.request, '/agent/enroll', {
    id: host.id,
    token: installCommand.split("'").at(-2),
    agentDigest: createHash('sha256').update(key).digest('base64url'),
  })
  const socket = new WebSocket(`${process.env.BASE_URL!.replace(/^http/, 'ws')}/ws/agent/${host.id}`, {
    headers: { Authorization: `Bearer ${key}` },
  })
  await once(socket, 'open')
  const send = (frame: object) => socket.send(JSON.stringify(frame))
  return { socket, send }
}

export function inventory(serverId: string) {
  const states: Container['status'][] = ['running', 'paused', 'stopped', 'exited']
  const containers: Container[] = states.map((status, idx) => ({
    id: `test-${idx}`,
    name: ['nginx-proxy-manager', 'cache', 'backup', 'queue'][idx],
    image: 'alpine:3.22',
    serverId,
    status,
    exitCode: idx === 3 ? 137 : 0,
    ports: Array.from({ length: 12 }, (_, port) => `${8000 + port}/tcp`),
    env: ['EXAMPLE_LABEL=' + 'demo'.repeat(30)],
    mounts: [
      { source: '/data', destination: '/cache', rw: false },
      { source: '/tmp', destination: '/work', rw: true },
    ],
    createdAt: new Date().toISOString(),
  }))
  return {
    containers,
    images: [{ id: 'image-1', name: 'alpine:3.22', usedBy: ['cache'] }],
    networks: [{ id: 'bridge', name: 'bridge', system: true }],
    volumes: [{ id: 'spare', name: 'spare', usedBy: [] }],
    settings: {
      dockerVersion: '29',
      registryMirrors: ['https://mirror.example.org'],
      dataRoot: '/var/lib/docker',
      draft: [],
    },
  }
}
