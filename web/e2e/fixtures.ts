import { createHmac, randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { test as base, expect, type APIRequestContext, type Page } from '@playwright/test'
import type { Group, Profile, Server, Token, User } from '../src/api/types'

export const reviewShots = process.env.CVU_REVIEW_SHOTS === '1' && !process.env.GITHUB_ACTIONS && existsSync('/.dockerenv')
export const desktop = { width: 1092, height: 938 }
export const mobile = { width: 368, height: 808 }
export const unique = () => randomUUID().slice(0, 8)
const setupToken = process.env.CVU_SETUP_TOKEN!
// 每套测试库的凭据由专用初始化值派生，支持单测重跑且无需落盘会话。
export const owner = {
  email: 'owner@e2e.example.invalid',
  password: createHmac('sha256', setupToken).update('cvu-playwright-owner').digest('base64url'),
}
export const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
export const dialog = (page: Page, name: string) => page.getByRole('dialog', { name, exact: true })

export async function api<T>(request: APIRequestContext, path: string, body?: unknown): Promise<T> {
  const fetch = () => request.fetch(`/api/v1${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    data: body,
  })
  let response = await fetch()
  // 同一测试实例连续初始化登录时，按控制端指定的间隔重试一次。
  if (path === '/auth/login' && response.status() === 429) {
    const seconds = Number(response.headers()['retry-after'])
    if (seconds > 0) {
      await delay(seconds * 1000)
      response = await fetch()
    }
  }
  expect(response.ok(), `${path} 返回 ${response.status()}`).toBeTruthy()
  return response.json()
}
export async function shot(page: Page, name: string) {
  await page.evaluate(() => document.fonts.ready)
  const overflow = await page.evaluate(() => {
    const nodes = document.querySelectorAll<HTMLElement>(
      'main,.panel-body,.panel-head,.panel footer,.workspace',
    )
    return [...nodes]
      .filter((node) => node.clientWidth && node.scrollWidth > node.clientWidth + 1)
      .map((node) => node.className)
  })
  expect(overflow).toEqual([])
  // 功能回归始终检查布局，只有本地验收容器需要保存图片。
  if (reviewShots) {
    await page.screenshot({ path: base.info().outputPath(`${name}.png`), animations: 'disabled' })
  }
}
export async function login(page: Page) {
  await page.goto('/')
  await page.getByLabel('邮箱', { exact: true }).fill(owner.email)
  await page.getByLabel('密码', { exact: true }).fill(owner.password)
  await button(page, '登录').click()
  await expect(button(page, '账号菜单')).toBeVisible()
}
async function initialize(page: Page) {
  const status = await api<{ initialized: boolean }>(page.request, '/setup/status')
  if (status.initialized) return api<Profile>(page.request, '/auth/login', owner)
  await page.goto('/')
  await expect(page.getByRole('heading', { name: '创建所有者账号' })).toBeVisible()
  await shot(page, 'setup-owner')
  await page.getByLabel('Setup Token').fill(setupToken)
  await page.getByLabel('昵称').fill('回归管理员')
  await page.getByLabel('邮箱').fill(owner.email)
  await page.locator('input[autocomplete="new-password"]').first().fill(owner.password)
  await page.getByLabel('确认密码', { exact: true }).fill(owner.password)
  await button(page, '下一步').click()
  await page.getByLabel('站点标题').fill('回归测试工作空间')
  await expect(page.getByRole('switch', { name: '稍后配置默认宿主机' })).toBeChecked()
  await shot(page, 'setup-workspace')
  await button(page, '完成初始化').click()
  await expect(page.getByText('初始化已完成')).toBeVisible()
  await button(page, '进入控制台').click()
  await expect(page.getByRole('heading', { name: '服务器集群' })).toBeVisible()
  expect(await api(page.request, '/setup/status')).toEqual({ initialized: true })
  return api<Profile>(page.request, '/me')
}
interface Seed {
  hosts: Server[]
  group: Group
  profile: Profile
}
export const test = base.extend<{ signed: Page }, { seed: Seed }>({
  seed: [
    async ({ browser }, use) => {
      const page = await browser.newPage({
        baseURL: process.env.BASE_URL,
        viewport: desktop,
        reducedMotion: 'reduce',
      })
      const profile = await initialize(page)
      const groups = await api<Group[]>(page.request, '/groups')
      const group =
        groups.find((item) => item.name === '回归工作组') ??
        (await api<Group>(page.request, '/groups', { name: '回归工作组' }))
      const all = await api<Server[]>(page.request, '/servers')
      const hosts: Server[] = []
      for (let i = 1; i <= 20; i++) {
        const name = `回归节点 ${i}`
        const ip = `node-${i}.e2e.example.invalid`
        const existing = all.find((host) => host.ip === ip)
        if (existing) hosts.push(existing)
        else {
          const { server } = await api<{ server: Server }>(page.request, '/servers', {
            name,
            ip,
            mode: i <= 18 ? 'agent' : 'ssh',
            ...(i <= 18
              ? {}
              : {
                  username: 'tester',
                  password: randomUUID(),
                  fingerprint:
                    'SHA256:' +
                    createHmac('sha256', setupToken).update(ip).digest('base64').replace(/=+$/, ''),
                }),
            region: `测试区 ${(i % 5) + 1}`,
            lat: (i % 3) * 22 - 10,
            lng: 65 + (i % 6) * 19,
          })
          hosts.push(server)
        }
      }
      await api(page.request, '/auth/logout', {})
      await page.close()
      await use({ hosts, group, profile })
    },
    { scope: 'worker', auto: true },
  ],
  signed: async ({ page }, use) => {
    await api(page.request, '/auth/login', owner)
    await page.goto('/')
    await expect(button(page, '账号菜单')).toBeVisible()
    await use(page)
    await api(page.request, '/auth/logout', {})
  },
})

export function createMember(page: Page, seed: Seed) {
  const suffix = unique()
  return api<User>(page.request, '/members', {
    name: `测试成员 ${suffix}`,
    email: `${suffix}@e2e.example.invalid`,
    password: randomUUID(),
    role: 'Member',
    groupId: seed.group.id,
    serverIds: [seed.hosts[0].id],
    includeFutureHosts: false,
    permissions: ['server:read', 'notes:read', 'docker:read'],
  })
}
export async function createToken(page: Page, seed: Seed) {
  const result = await api<{ token: Token }>(page.request, '/tokens', {
    name: `测试令牌 ${unique()}`,
    owner: '测试负责人',
    purpose: '回归校验',
    task: '只读巡检',
    serverIds: seed.hosts.slice(0, 2).map((item) => item.id),
    scopes: ['server:read'],
    expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
  })
  return result.token
}
export { expect }
