import { createHash, randomBytes } from 'node:crypto'
import { once } from 'node:events'
import type { Page } from '@playwright/test'
import WebSocket from 'ws'
import { api, button, dialog, expect, mobile, shot, test } from './fixtures'
import type { Container, Metrics, Server } from '../src/api/types'

const metrics: Metrics = {
  cpu: 0, cpuCores: 4, cpuModel: '测试处理器', mem: 34.5, memTotal: 8 * 1024 ** 3,
  load: 1.25, os: 'Linux', kernel: '6.12', uptime: 300, netDown: 920000, netUp: 102400,
  disks: [
    { mount: '/', total: 100, used: 20, pct: 20 },
    { mount: '/data', total: 200, used: 80, pct: 40 },
  ],
}

async function agent(page: Page, host: Server) {
  const { installCommand } = await api<{ installCommand: string }>(page.request, `/servers/${host.id}/enrollment`, {})
  const key = randomBytes(32).toString('base64url')
  await api(page.request, '/agent/enroll', {
    id: host.id, token: installCommand.split("'").at(-2), agentDigest: createHash('sha256').update(key).digest('base64url'),
  })
  const socket = new WebSocket(`${process.env.BASE_URL!.replace(/^http/, 'ws')}/ws/agent/${host.id}`, {
    headers: { Authorization: `Bearer ${key}` },
  })
  await once(socket, 'open')
  const send = (frame: object) => socket.send(JSON.stringify(frame))
  return { socket, send }
}

function inventory(serverId: string) {
  const states: Container['status'][] = ['running', 'paused', 'stopped', 'exited']
  const containers: Container[] = states.map((status, idx) => ({
    id: `test-${idx}`, name: ['nginx-proxy-manager', 'cache', 'backup', 'queue'][idx],
    image: 'alpine:3.22', serverId, status, exitCode: idx === 3 ? 137 : 0,
    ports: ['80/tcp', '443/tcp'], env: ['EXAMPLE_LABEL=' + 'demo'.repeat(30)], mounts: [],
    createdAt: new Date().toISOString(),
  }))
  return { containers, images: [], networks: [], volumes: [], settings: {
    dockerVersion: '29', registryMirrors: ['https://mirror.example.org'], dataRoot: '/var/lib/docker', draft: [],
  } }
}

test('模拟探针 · 在线口径、双端容器定位、嵌套弹窗与批量取消', async ({ signed: page, seed }) => {
  const hosts = seed.hosts.slice(0, 18)
  const peers = await Promise.all(hosts.map(host => agent(page, host)))
  const active = peers.slice(0, 16)
  const commands: string[] = []
  const report = () => active.forEach(peer => peer.send({ type: 'sample', metrics }))
  const timer = setInterval(report, 6000)
  try {
    for (const [i, peer] of peers.entries()) {
      const data = inventory(hosts[i].id)
      if (i) data.containers = []
      peer.socket.on('message', raw => {
        const { id, type } = JSON.parse(raw.toString())
        if (type === 'action') commands.push(id)
        if (type === 'inventory' || type === 'action') peer.send({ type: 'result', id, inventory: data })
      })
      peer.send({ type: 'index', inventory: data })
    }
    report()
    peers[16].send({ type: 'sample', metrics })
    peers[16].socket.close()
    const all = await api<Server[]>(page.request, '/servers')
    const monitored = all.filter(host => host.mode === 'agent')
    const offline = page.getByTestId('host-card').filter({ hasText: hosts[16].name })
    await expect(offline).toContainText('离线')
    await expect(page.locator('.map-card')).toContainText(`探针在线 16/${monitored.length}`)
    await expect(page.locator('.map-card')).toContainText('纯 SSH 2')
    await page.setViewportSize(mobile)
    await expect(page.getByTestId('host-card').nth(3)).toBeInViewport({ ratio: 1 })
    await expect(page.getByTestId('host-card').first()).toContainText('CPU 0%')
    await shot(page, 'mobile-live')
    await button(page, `查看主机 ${hosts[16].name}`).click()
    await expect(page.locator('.server-details')).toContainText('离线')
    await expect(page.locator('.telemetry')).not.toContainText('0%')
    await expect(button(page, '写备忘')).toHaveCount(1)
    await button(page, '主机').click()
    for (const size of [mobile, { width: 1092, height: 938 }]) {
      await page.setViewportSize(size)
      await page.getByRole('searchbox', { name: '全局搜索' }).click()
      const palette = dialog(page, '随处搜索')
      await palette.getByRole('combobox').fill('nginx-proxy-manager')
      const match = palette.getByRole('option', { name: /nginx-proxy-manager/ })
      await expect(match).toContainText(hosts[0].name)
      await match.click()
      const detail = dialog(page, 'nginx-proxy-manager')
      await expect(detail).toContainText(hosts[0].name)
      await button(page, '环境与挂载').click()
      await page.getByRole('button', { name: /^EXAMPLE_LABEL/ }).click()
      await expect(dialog(page, '环境变量')).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(detail).toBeVisible()
      await page.keyboard.press('Escape')
      if (size === mobile) await button(page, '主机').click()
    }
    const box = page.getByRole('checkbox', { name: '选择 nginx-proxy-manager' })
    await box.check()
    await button(page, '批量重启').click()
    await expect(dialog(page, '确认重启 1 个容器')).toContainText(hosts[0].name)
    await page.keyboard.press('Escape')
    await button(page, '批量停止').click()
    await button(page, '取消').click()
    await page.getByRole('button', { name: /^已停止 1/ }).click()
    await expect(button(page, '批量重启')).toHaveCount(0)
    await page.getByRole('button', { name: /^全部 4/ }).click()
    await expect(box).not.toBeChecked()
    await expect(page.locator('.docker')).toContainText('退出码 137')
    expect(commands).toEqual([])
    await shot(page, 'desktop-docker')
  } finally {
    clearInterval(timer)
    peers.forEach(peer => peer.socket.close())
  }
})
