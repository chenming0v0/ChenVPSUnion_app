import { randomUUID } from 'node:crypto'
import {
  api,
  button,
  createMember,
  createToken,
  dialog,
  expect,
  login,
  mobile,
  shot,
  test,
  unique,
} from './fixtures'
import type { AccessList, AuditEntry, Profile, Server, Token, User } from '../src/api/types'

test('首次建号后可重新登录，地图记忆和双端主机列表', async ({ page, seed }) => {
  await login(page)
  await expect(page.getByRole('heading', { name: '服务器集群' })).toBeVisible()
  await expect(page.locator('.map-surface[aria-busy="false"] canvas').first()).toBeVisible()
  await shot(page, 'desktop-hosts')
  await button(page, '2D 地图').click()
  await expect(page.locator('[aria-label="二维节点分布"][aria-busy="false"] canvas').first()).toBeVisible()
  await shot(page, 'desktop-map')
  await button(page, '收起地图').click()
  await page.reload()
  await expect(button(page, '展开地图')).toBeVisible()
  await expect(page.locator('.map-stage')).toHaveCount(0)
  await expect(button(page, `查看主机 ${seed.hosts[0].name}`)).toBeVisible()
  await shot(page, 'desktop-collapsed')
  const region = page.locator('.region-card').filter({ hasText: seed.hosts[0].region })
  await region.click()
  const localHosts = seed.hosts.filter(
    (host) => host.mode === 'agent' && host.region === seed.hosts[0].region,
  )
  await expect(page.getByTestId('host-card')).toHaveCount(localHosts.length)
  await button(page, '展开地图').click()
  await expect(region).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('host-card')).toHaveCount(localHosts.length)
  await page.locator('.region-card').filter({ hasText: '全部国家' }).click()
  await page.setViewportSize(mobile)
  await expect(page.getByRole('navigation', { name: '手机端主导航' })).toBeVisible()
  await expect(page.getByTestId('host-card').nth(3)).toBeInViewport({ ratio: 1 })
  const pending = page
    .getByTestId('host-card')
    .filter({ has: button(page, `查看主机 ${seed.hosts[0].name}`) })
  await expect(pending).not.toContainText('0%')
  await shot(page, 'mobile-hosts')
  await button(page, 'Agent').click()
  await expect(page.getByText('AI 运维助手正在开发中')).toBeVisible()
  await expect(page.locator('.m-search-wrap')).toBeHidden()
  await button(page, '主机').click()
  await button(page, '账号菜单').click()
  await button(page, '退出登录').click()
  await button(page, '确认退出').click()
  await expect(button(page, '登录')).toBeVisible()
})

test('桌面团队 · 创建空授权成员，筛选并分配主机，保留未编辑权限', async ({ signed: page, seed }) => {
  const suffix = unique()
  const name = `只读账号 ${suffix}`
  const total = (await api<Server[]>(page.request, '/servers')).length
  await button(page, '团队与权限').click()
  const totalHosts = page.locator('.team-total-hosts')
  await expect(totalHosts).toBeVisible()
  await expect(totalHosts).toHaveText(`主机 ${total}`)
  await button(page, '创建成员账号').click()
  const form = dialog(page, '创建成员账号')
  await form.getByLabel('昵称').fill(name)
  await form.getByLabel('邮箱').fill(`${suffix}@e2e.example.invalid`)
  await form.getByLabel('初始密码').fill(randomUUID())
  await form.getByLabel('工作组').selectOption(seed.group.id)
  await form.getByLabel('团队角色').selectOption('Viewer')
  await expect(form.getByText(/当前未选择主机/)).toBeVisible()
  await button(page, '预览成员账号').click()
  await expect(dialog(page, '确认创建成员账号')).toContainText('无主机访问权限')
  await button(page, '确认创建').click()
  await expect(form).toHaveCount(0)
  await page.getByRole('combobox', { name: '工作组筛选' }).selectOption(seed.group.id)
  await page.getByRole('combobox', { name: '角色筛选' }).selectOption('Viewer')
  await page.getByRole('combobox', { name: '状态筛选' }).selectOption('active')
  await page.getByLabel('搜索成员').fill(name)
  const card = button(page, `查看成员 ${name}`)
  const scope = page.getByRole('row').filter({ has: card }).locator('.team-scope')
  await expect(scope).toHaveText('0 台（无访问）')
  await expect(scope).toHaveAttribute('title', '无主机访问权限')
  await shot(page, 'desktop-team')
  await card.click()
  const detail = dialog(page, '成员权限详情（只读）')
  await detail.getByRole('button', { name: '编辑权限', exact: true }).click()
  const editor = dialog(page, '编辑成员权限')
  const host = seed.hosts[6]
  await editor.getByLabel('搜索主机').fill(host.ip)
  await editor.getByRole('checkbox', { name: new RegExp(host.name) }).check()
  await button(page, '预览变更').click()
  await expect(dialog(page, '确认权限变更')).toContainText(host.name)
  const patch = page.waitForRequest(
    (request) => request.method() === 'PATCH' && request.url().includes('/members/'),
  )
  await button(page, '确认保存').click()
  expect((await patch).postDataJSON()).toEqual({ serverIds: [host.id] })
  await expect(scope).toHaveText('1 台指定主机')
  await expect(scope).toHaveAttribute('title', `1 / ${total} 台，不含今后新增主机`)
  const members = await api<AccessList<User>>(page.request, '/members')
  expect(members.items.find((item) => item.name === name)?.permissions).toEqual(['server:read'])
})

test('手机团队 · 只读核对、全量与零访问切换、暂停恢复和移除', async ({ signed: page, seed }) => {
  const member = await createMember(page, seed)
  const task = `巡检任务 ${unique()}`
  await api(page.request, '/tokens', {
    name: `关联凭据 ${unique()}`,
    owner: member.name,
    ownerId: member.id,
    purpose: '成员交接回归',
    task,
    serverIds: [seed.hosts[0].id],
    scopes: ['server:read'],
    expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
  })
  await page.setViewportSize(mobile)
  await button(page, '更多').click()
  await page.getByText('团队成员与主机权限', { exact: true }).click()
  const card = button(page, `查看成员 ${member.name}`)
  await card.click()
  const detail = dialog(page, '成员权限详情（只读）')
  await expect(detail.getByRole('checkbox')).toHaveCount(0)
  await expect(detail).toContainText(seed.hosts[0].name)
  await expect(detail).toContainText('notes:read')
  await expect(detail).toContainText(task)
  await shot(page, 'mobile-team-detail')
  await detail.getByRole('button', { name: '编辑权限', exact: true }).click()
  await button(page, '全部主机（含今后新增）').click()
  await button(page, '预览变更').click()
  await expect(dialog(page, '确认权限变更')).toContainText('含今后新增主机')
  await button(page, '确认保存').click()
  await expect(card).toContainText('含今后新增')
  await expect(card).toContainText(`全部 ${seed.hosts.length} 台主机`)
  await card.click()
  await detail.getByRole('button', { name: '编辑权限', exact: true }).click()
  await button(page, '指定主机').click()
  await button(page, '预览变更').click()
  const review = dialog(page, '确认权限变更')
  await expect(review).toContainText('无主机访问权限')
  await review.getByRole('button', { name: '取消' }).click()
  const members = await api<AccessList<User>>(page.request, '/members')
  expect(members.items.find((item) => item.id === member.id)?.includeFutureHosts).toBe(true)
  await button(page, '预览变更').click()
  await button(page, '确认保存').click()
  await expect(card).toContainText('无主机访问权限')
  for (const [action, label] of [
    ['暂停', '已暂停'],
    ['恢复', '正常'],
    ['移除', ''],
  ]) {
    await card.click()
    await button(page, action === '移除' ? '移除成员' : `${action}访问`).click()
    await expect(dialog(page, `${action}成员访问`)).toContainText(member.email)
    await expect(dialog(page, `${action}成员访问`)).toContainText(task)
    if (action === '暂停') {
      await shot(page, 'mobile-team-pause')
      await button(page, '取消').click()
      await expect(detail).toContainText('正常')
      await button(page, '暂停访问').click()
    }
    await button(page, `确认${action}`).click()
    if (label) await expect(card).toContainText(label)
    else await expect(card).toHaveCount(0)
  }
})

test('桌面 Token · 空选阻断、短期只读、归属与一次性密钥', async ({ signed: page, seed }) => {
  const name = `只读凭据 ${unique()}`
  await button(page, 'Token & API').click()
  await button(page, '签发新 Token').click()
  const form = dialog(page, '签发新 Token')
  await form.getByLabel('Token 名称').fill(name)
  await form.getByRole('combobox', { name: '关联团队成员' }).selectOption(seed.profile.user.id)
  await expect(form.getByLabel('负责人', { exact: true })).toHaveValue(seed.profile.user.name)
  await form.getByLabel('负责人').fill('巡检负责人')
  await form.getByLabel('用途').fill('只读检查')
  await form.getByLabel('关联任务').fill('每日巡检')
  await expect(form.locator('input:checked')).toHaveCount(0)
  await button(page, '核对授权').click()
  await expect(form.getByText('请至少选择一台授权主机')).toBeVisible()
  await expect(form.getByText('请至少选择一项操作权限')).toBeVisible()
  await form.getByRole('checkbox', { name: new RegExp(`^${seed.hosts[0].name} `) }).check()
  await button(page, '核对授权').click()
  await expect(form.getByText('请至少选择一项操作权限')).toBeVisible()
  await button(page, '短期只读监控（7 天）').click()
  await expect(form.getByTestId('permission-picker').locator('input:checked')).toHaveCount(2)
  await button(page, '核对授权').click()
  const check = dialog(page, '核对 Token 授权')
  await expect(check).toContainText('server:read')
  await expect(check).toContainText('docker:read')
  await expect(check).not.toContainText('bash:exec')
  await shot(page, 'desktop-token-review')
  await button(page, '确认签发').click()
  await expect(dialog(page, 'Token 签发成功').locator('pre')).not.toBeEmpty()
  await button(page, '已保存，关闭').click()
  await expect(dialog(page, 'Token 签发成功')).toHaveCount(0)
  const row = page.getByRole('row', { name })
  await expect(row).toContainText('巡检负责人')
  await expect(row).toContainText('每日巡检')
  await expect(row).toContainText('尚未使用')
  await row.getByRole('button', { name: '展开明细' }).click()
  const detail = dialog(page, '令牌详情')
  await expect(detail).toContainText(name)
  await expect(detail).toContainText(seed.hosts[0].name)
})

test('手机 Token · 更多与头像入口共享名单，暂停、恢复、永久吊销', async ({ signed: page, seed }) => {
  const token = await createToken(page, seed)
  await page.setViewportSize(mobile)
  await button(page, '更多').click()
  await page.getByText('API Tokens & 权限范围', { exact: true }).click()
  const card = page.getByRole('article', { name: token.name })
  await card.getByRole('button', { name: '展开明细' }).click()
  for (const host of seed.hosts.slice(0, 2)) await expect(card).toContainText(host.name)
  const expiry = await card
    .locator('dt')
    .filter({ hasText: '到期时间' })
    .evaluate((node) => node.nextElementSibling?.textContent)
  expect(expiry).toBeTruthy()
  await shot(page, 'mobile-token-detail')
  await card.getByRole('button', { name: '更多 Token 操作' }).click()
  await button(page, '永久吊销').click()
  await button(page, '取消').click()
  await expect(card).toContainText('运行中')
  const saved = await api<AccessList<Token>>(page.request, '/tokens')
  expect(saved.items.find((item) => item.id === token.id)?.status).toBe('active')
  await card.getByRole('switch', { name: '暂停' }).click()
  await button(page, '确认暂停').click()
  await expect(card).toContainText('已暂停')
  await button(page, '主机').click()
  await button(page, '账号菜单').click()
  await page.locator('.m-acc-manage-bar').click()
  await page.locator('.m-acc-menu-item[data-page=manage-tokens]').click()
  await expect(card).toContainText(expiry!)
  await expect(card).toContainText('已暂停')
  await card.getByRole('switch', { name: '恢复' }).click()
  await button(page, '确认恢复').click()
  await expect(card).toContainText('运行中')
  await card.getByRole('button', { name: '更多 Token 操作' }).click()
  await button(page, '永久吊销').click()
  await expect(dialog(page, '永久吊销 Token')).toContainText('凭据将永久失效')
  await shot(page, 'mobile-token-revoke')
  await button(page, '确认永久吊销').click()
  await expect(card).toContainText('已吊销')
  await expect(card.getByRole('switch', { name: '恢复' })).toHaveCount(0)
  const records = await api<AuditEntry[]>(page.request, '/audit')
  expect(records.filter((item) => item.target === token.id).map((item) => item.action)).toEqual([
    'token.revoked',
    'token.active',
    'token.paused',
    'token.issue',
  ])
})

test('访客首次只分配第七台主机，手机双入口复核身份与授权', async ({ signed: page, seed }) => {
  const name = `访客 ${unique()}`
  const host = seed.hosts[6]
  await button(page, '团队与权限').click()
  await button(page, '创建成员账号').click()
  const form = dialog(page, '创建成员账号')
  await form.getByLabel('昵称').fill(name)
  await form.getByLabel('邮箱').fill(`${unique()}@e2e.example.invalid`)
  await form.getByLabel('初始密码').fill(randomUUID())
  await form.getByLabel('工作组').selectOption(seed.group.id)
  await expect(form.getByLabel('团队角色')).toHaveValue('Viewer')
  await expect(form.getByTestId('host-picker').getByRole('checkbox')).toHaveCount(seed.hosts.length)
  await form.getByLabel('搜索主机').fill(host.ip)
  await form.getByTestId('host-picker').getByRole('checkbox').check()
  await button(page, '预览成员账号').click()
  const review = dialog(page, '确认创建成员账号')
  for (const value of [seed.group.name, 'Viewer', host.name, 'server:read'])
    await expect(review).toContainText(value)
  await expect(review.locator('li')).toHaveCount(2)
  await expect(review).not.toContainText('docker:restart')
  await shot(page, 'desktop-visitor')
  await button(page, '确认创建').click()
  const card = button(page, `查看成员 ${name}`)
  const scope = page.getByRole('row').filter({ has: card }).locator('.team-scope')
  await expect(scope).toHaveText('1 台指定主机')
  await expect(scope).toHaveAttribute('title', `1 / ${seed.hosts.length} 台，不含今后新增主机`)
  const owner = button(page, `查看成员 ${seed.profile.user.name}`)
  await page.getByRole('combobox', { name: '工作组筛选' }).selectOption(seed.group.id)
  await expect(owner).toHaveCount(0)
  await expect(card).toBeVisible()
  await button(page, '重置').click()
  await expect(owner).toBeVisible()
  await page.setViewportSize(mobile)
  for (const entry of ['更多', '账号菜单']) {
    await button(page, '主机').click()
    await button(page, entry).click()
    if (entry === '更多') await page.getByText('团队成员与主机权限', { exact: true }).click()
    else await button(page, '管理团队成员与主机权限').click()
    await card.click()
    const detail = dialog(page, '成员权限详情（只读）')
    await expect(detail).toContainText(host.ip)
    await expect(detail.locator('li')).toHaveCount(2)
    await expect(detail).toContainText('server:read')
    await page.keyboard.press('Escape')
  }
  expect((await api<Profile>(page.request, '/me')).user.id).toEqual(seed.profile.user.id)
  const members = await api<AccessList<User>>(page.request, '/members')
  const visitor = members.items.find((item) => item.name === name)!
  expect(visitor.serverIds).toEqual([host.id])
  expect(visitor.permissions).toEqual(['server:read'])
  const log = await api<AuditEntry[]>(page.request, '/audit')
  expect(log.some((item) => item.target === visitor.id && item.action === 'member.create')).toBe(true)
})

test('Token · 显式选择当前全部主机，签发前后逐台核对', async ({ signed: page, seed }) => {
  const name = `全量巡检 ${unique()}`
  await button(page, 'Token & API').click()
  await button(page, '签发新 Token').click()
  const form = dialog(page, '签发新 Token')
  await form.getByLabel('Token 名称').fill(name)
  await form.getByLabel('用途').fill('核对全量主机')
  await button(page, '短期只读监控（7 天）').click()
  await button(page, '核对授权').click()
  await expect(form.getByText('请至少选择一台授权主机')).toBeVisible()
  await button(page, '选中当前结果').click()
  await button(page, '核对授权').click()
  const review = dialog(page, '核对 Token 授权')
  await expect(review).toContainText(`主机名单 · ${seed.hosts.length} 台`)
  await expect(review.locator('.access-list').first().locator('li')).toHaveCount(seed.hosts.length)
  await shot(page, 'desktop-token-all')
  await button(page, '确认签发').click()
  await button(page, '已保存，关闭').click()
  const token = page.getByRole('row', { name })
  await token.getByRole('button', { name: '展开明细' }).click()
  const detail = dialog(page, '令牌详情')
  await expect(detail).toContainText(name)
  await expect(detail).toContainText(`${seed.hosts.length} / ${seed.hosts.length} 台`)
  const addresses = await detail.locator('.access-list').first().locator('code').allTextContents()
  expect(addresses.sort()).toEqual(seed.hosts.map((host) => host.ip).sort())
})
