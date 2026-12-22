import type { AccessList, Token } from '../src/api/types'
import { api, button, dialog, expect, test, unique } from './fixtures'

test('Token 列表 · 分页筛选、取消无写入、跨页批量暂停与吊销', async ({ signed: page, seed }) => {
  const prefix = `巡检 ${unique()}`
  const ids: string[] = []
  for (let i = 0; i < 11; i++) {
    const { token } = await api<{ token: Token }>(page.request, '/tokens', {
      name: `${prefix}-${i}`,
      owner: seed.profile.user.name,
      ownerId: seed.profile.user.id,
      task: '巡检',
      purpose: '列表回归',
      serverIds: [seed.hosts[0].id],
      scopes: ['server:read'],
      expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
    })
    ids.push(token.id)
  }
  const writes: string[] = []
  page.on('request', (request) => {
    if (/\/api\/v1\/tokens\b/.test(request.url()) && request.method() !== 'GET') writes.push(request.method())
  })
  await page.setViewportSize({ width: 1440, height: 960 })
  await button(page, 'Token & API').click()
  const rows = page.getByRole('table', { name: 'API 令牌' }).locator('tbody tr')
  const search = page.getByLabel('搜索令牌')
  await search.fill(prefix)
  await search.press('Enter')
  await page.getByLabel('用途筛选').selectOption('team')
  await expect(rows).toHaveCount(10)
  await button(page, 'API 调试').click()
  await button(page, '发送请求').click()
  await expect(dialog(page, 'API 调试')).toContainText('请求成功')
  await page.keyboard.press('Escape')
  const first = rows.first()
  await first.getByRole('switch').click()
  await button(page, '取消').click()
  await expect(first.getByRole('switch')).toBeChecked()
  await first.locator('md-checkbox').click()
  await expect(page.locator('thead md-checkbox')).toHaveJSProperty('indeterminate', true)
  await button(page, '下一页').click()
  await expect(rows).toHaveCount(1)
  await page.locator('thead md-checkbox').click()
  await expect(page.locator('.m3-mgmt-foot')).toContainText('已选 2 项')
  await button(page, '吊销所选').click()
  await button(page, '取消').click()
  expect(writes).toEqual([])
  await button(page, '暂停所选').click()
  await button(page, '确认暂停').click()
  await expect(first).toContainText('已暂停')
  await page.getByLabel('状态筛选').selectOption('paused')
  await expect(rows).toHaveCount(2)
  await page.locator('thead md-checkbox').click()
  await expect(button(page, '暂停所选')).toBeDisabled()
  await button(page, '吊销所选').click()
  await button(page, '确认永久吊销').click()
  await expect(page.getByText('暂无匹配的 API 令牌')).toBeVisible()
  await page.getByLabel('状态筛选').selectOption('')
  await page.getByLabel('每页条数').selectOption('20')
  await expect(rows).toHaveCount(11)
  const list = await api<AccessList<Token>>(page.request, '/tokens')
  const states = list.items.filter((item) => ids.includes(item.id)).map((item) => item.status)
  expect(states).toEqual(['revoked', ...Array(9).fill('active'), 'revoked'])
  expect(writes).toEqual(['PATCH', 'PATCH', 'DELETE', 'DELETE'])
})
