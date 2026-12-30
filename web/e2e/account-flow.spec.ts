import { createHash, randomUUID } from 'node:crypto'
import type { Page } from '@playwright/test'
import type { Note, Profile, Server } from '../src/api/types'
import { api, button, createMember, createToken, desktop, dialog, expect, login, mobile, owner, reviewShots, test, unique } from './fixtures'

test.use({ actionTimeout: 4500 })

// Run this suite against an isolated test database. Only log labels, never form values.
function ok(area: string, control: string, result: string) {
  console.log('BUTTON_OK', JSON.stringify([area, control, result]))
}
async function capture(page: Page, name: string) {
  const dir = process.env.VERIFY_SHOTS
  if (!dir || !reviewShots) return
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: `${dir}/${name}.png`, animations: 'disabled' })
}
const sheet = (page: Page) => page.locator('#mobileAccountSheet')
const manage = (page: Page) => sheet(page).locator('.m-acc-manage-bar')
const teamBar = (page: Page) => sheet(page).locator('.m-acc-team-strip')
async function avatar(page: Page) {
  await page.setViewportSize(mobile)
  await button(page, '账号菜单').click()
  await expect(sheet(page)).toContainText(owner.email)
  await expect(manage(page)).toBeVisible()
}
async function management(page: Page) {
  await avatar(page)
  await manage(page).click()
  await expect(teamBar(page)).toBeVisible()
  await expect(sheet(page)).toContainText(owner.email)
}
async function subpage(page: Page, title: string) {
  await management(page)
  await sheet(page).getByText(title, { exact: true }).click()
  await expect(teamBar(page)).toBeHidden()
}

test('手机头像 · 切换器与管理页双向导航', async ({ signed: page }) => {
  await avatar(page)
  const panel = sheet(page)
  const hosts = await api<Server[]>(page.request, '/servers')
  await expect(panel).toContainText(`${hosts.length} 台`)
  await capture(page, 'avatar')
  ok('手机首页', '头像', '展示当前登录邮箱和实际主机数')
  await panel.locator('[data-action="close-mobile-account"]').click()
  await expect(panel).toBeHidden()
  ok('头像菜单', '关闭', '回到主机列表')
  await management(page)
  await capture(page, 'management')
  ok('头像菜单', '管理账号', '进入独立管理页，当前账号一致')
  for (const [selector, label] of [['.m-acc-mini-avatar', '顶部头像'], ['.m-acc-expand-btn', '切换账号']]) {
    if (selector === '.m-acc-mini-avatar') {
      await page.setViewportSize({ width: 368, height: 540 })
      const scroller = panel.locator('#mAccScroll')
      await expect.poll(() => scroller.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeGreaterThan(74)
      await scroller.evaluate((el) => el.scrollTo(0, el.scrollHeight))
      await expect(panel.locator(selector)).toHaveAttribute('aria-hidden', 'false')
    }
    await panel.locator(selector).click()
    await page.setViewportSize(mobile)
    await expect(manage(page)).toBeVisible()
    ok('管理账号', label, '回到账号切换器')
    await manage(page).click()
  }
  await panel.locator('.m-acc-avatar').click()
  await expect(panel).toContainText('个人资料照片')
  ok('管理账号', '资料头像', '进入个人信息')
  await panel.locator('.m-acc-topbar-avatar').click()
  await expect(manage(page)).toBeVisible()
  ok('个人信息', '切换账号', '回到账号切换器')
  await panel.locator('.m-acc-avatar-edit').click()
  await expect(panel).toContainText('个人资料照片')
  ok('头像菜单', '编辑头像入口', '进入个人信息')
  await panel.getByRole('button', { name: '返回', exact: true }).click()
  await expect(teamBar(page)).toBeVisible()
  await panel.locator('[data-action="close-mobile-account"]').click()
  await expect(panel).toBeHidden()
  ok('管理账号', '关闭', '整层关闭')
})

test('手机管理 · 七项入口内容、返回目标', async ({ signed: page, seed }) => {
  const member = await createMember(page, seed)
  const token = await createToken(page, seed)
  const panel = sheet(page)
  await management(page)
  for (const [label, target] of [
    ['团队成员', member.name], ['团队与主机权限分配', member.name],
    ['API Token 与访问凭证', token.name], ['个人信息', '个人资料照片'],
    ['安全性与登录', '两步验证'], ['关联的设备与云同步', '已登录设备'],
    ['操作与安全日志', '操作日志'],
  ]) {
    if (label === '团队成员') await teamBar(page).click()
    else await panel.getByText(label, { exact: true }).click()
    await expect(teamBar(page)).toBeHidden()
    await expect(panel).toContainText(target)
    ok('管理账号', label, target === member.name ? '展示本轮新增成员' : target === token.name ? '展示本轮签发的测试令牌名' : `页面可见「${target}」`)
    const back = panel.getByRole('button', { name: '返回', exact: true })
    await back.click()
    if (label === '操作与安全日志') {
      await expect(panel).toContainText('两步验证')
      await back.click()
    }
    await expect(teamBar(page)).toBeVisible()
    ok(label, '返回', label === '操作与安全日志' ? '先到安全性与登录，再到管理页' : '回到管理页')
  }
})

test('头像菜单 · 云端状态实际刷新', async ({ signed: page }) => {
  await avatar(page)
  const [response] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/servers') && r.ok()),
    sheet(page).getByText('同步云端状态').click(),
  ])
  await expect(sheet(page)).toBeHidden()
  expect((await response.json()).length).toBeGreaterThan(0)
  ok('头像菜单', '同步云端状态', '关闭并收到服务器列表响应')
})

test('头像菜单 · 登录其他账号', async ({ page }) => {
  await login(page)
  await avatar(page)
  await sheet(page).getByText('登录其他账号').click()
  await button(page, '继续登录').click()
  await expect(button(page, '登录')).toBeVisible()
  expect((await page.request.get('/api/v1/me')).status()).toBe(401)
  ok('头像菜单', '登录其他账号', '返回登录页并退出测试账号')
})

test('个人信息 · 修改、回显并恢复姓名', async ({ signed: page, seed }) => {
  const next = `测试甲${unique()}`
  for (const name of [next, seed.profile.user.name]) {
    await subpage(page, '个人信息')
    const panel = sheet(page)
    await panel.getByText('姓名', { exact: true }).click()
    const form = dialog(page, '修改姓名')
    await form.getByRole('textbox').fill(name)
    await form.getByRole('button', { name: '保存' }).click()
    await expect(form).toBeHidden()
    await expect(panel).toContainText(name)
    await page.reload()
    await avatar(page)
    await expect(panel).toContainText(name)
    expect((await api<Profile>(page.request, '/me')).user.name).toBe(name)
    await page.keyboard.press('Escape')
  }
  ok('个人信息', '姓名 / 保存', '修改并还原，刷新后头像与后端一致')
})

test('个人信息 · 筛选、清空与收起', async ({ signed: page }) => {
  await subpage(page, '个人信息')
  const panel = sheet(page)
  const search = panel.locator('.m-acc-topbar [data-action="m-acc-toggle-search"]')
  await search.click()
  const input = panel.getByPlaceholder(/筛选当前页面/)
  await input.fill('邮箱')
  const phone = panel.getByText('电话', { exact: true })
  await expect(phone).toBeHidden()
  await expect(panel.getByText('邮箱', { exact: true })).toBeVisible()
  ok('个人信息', '搜索', '仅匹配邮箱，电话隐藏')
  await panel.locator('[data-action="m-acc-clear-search"]').click()
  await expect(input).toHaveValue('')
  await expect(phone).toBeVisible()
  ok('个人信息', '清空', '电话行恢复')
  await search.click()
  await expect(input).toBeHidden()
  ok('个人信息', '再次点击搜索', '收起筛选栏')
})

test('桌面回归 · 账号菜单及接入入口、取消不写库', async ({ signed: page }) => {
  await page.setViewportSize(desktop)
  await button(page, '账号菜单').click()
  await expect(page.locator('.account-popover')).toContainText(owner.email)
  await expect(sheet(page)).toBeHidden()
  await page.keyboard.press('Escape')
  await expect(page.locator('.account-popover')).toBeHidden()
  ok('桌面', '账号菜单 / Esc', '桌面独立浮层，退出后消失')
  const before = await api<Server[]>(page.request, '/servers')
  await page.getByRole('main').getByRole('button', { name: '接入主机', exact: true }).click()
  const form = dialog(page, '接入主机')
  await expect(form.locator('[name="name"]')).toBeVisible()
  await capture(page, 'desktop-add')
  ok('桌面', '接入主机', '打开主机表单')
  await form.locator('[name="name"]').fill('不应入库')
  await form.getByRole('button', { name: '取消' }).click()
  await expect(form).toBeHidden()
  expect(await api<Server[]>(page.request, '/servers')).toHaveLength(before.length)
  ok('桌面接入', '取消', '关闭后查询主机数量未变')
})

// Isolated from the shared 20-host suite: two new hosts would change expected inventory totals.
test.describe('手机主机写入', () => {
  test.skip(process.env.CVU_ISOLATED_ONBOARD !== '1', '需要独占临时库，单独运行本文件')
  test('手机头像 · SSH 资料与初始备忘落库', async ({ signed: page }) => {
    await avatar(page)
    await sheet(page).getByText('接入更多主机').click()
    const form = dialog(page, '接入主机')
    await expect(sheet(page)).toBeHidden()
    await expect(form.locator('[name="name"]')).toBeVisible()
    await capture(page, 'mobile-add')
    ok('头像菜单', '接入更多主机', '账号层关闭，进入新增主机表单')
    const name = `测试主机 ${unique()}`
    const ip = `test-${unique()}.example.invalid`
    await form.locator('[name="name"]').fill(name)
    await form.locator('[name="ip"]').fill(ip)
    await expect(form.locator('[name="privateKey"]')).toBeVisible()
    await form.locator('.cf-auth-tab[data-mode=password]').click()
    await form.locator('.cf-auth-tab[data-mode=key]').click()
    await expect(form.locator('[name="privateKey"]')).toBeVisible()
    ok('接入主机', 'SSH 密钥', '切回私钥输入')
    await form.locator('.cf-auth-tab[data-mode=password]').click()
    await expect(form.locator('[name="password"]')).toBeVisible()
    ok('接入主机', '密码认证', '显示 SSH 密码框')
    await form.locator('summary').click()
    const values = { tag: '验证区', provider: '示例服务商', expireDate: '自购硬件', initialNote: `测试备忘 ${unique()}` }
    for (const [field, value] of Object.entries(values)) await form.locator(`[name="${field}"]`).fill(value)
    await form.locator('summary').click()
    await expect(form.locator('[name="tag"]')).toBeHidden()
    await form.locator('summary').click()
    await expect(form.locator('[name="tag"]')).toHaveValue(values.tag)
    ok('接入主机', '可选资料展开 / 收起', '再次展开保留输入')
    await form.locator('[name="username"]').fill('tester')
    await form.getByLabel('主机公钥 SHA256 指纹').fill(`SHA256:${createHash('sha256').update(ip).digest('base64').replace(/=+$/, '')}`)
    await form.locator('[name="password"]').fill(randomUUID())
    await form.locator('footer .submit').click()
    await expect(form).toBeHidden()
    await page.reload()
    await expect(button(page, '账号菜单')).toBeVisible()
    const saved = (await api<Server[]>(page.request, '/servers')).filter((row) => row.ip === ip)
    expect(saved).toHaveLength(1)
    const { initialNote, ...rest } = values
    expect(saved[0]).toMatchObject({ ...rest, name, mode: 'ssh', status: 'ssh-only' })
    const notes = await api<Note[]>(page.request, `/notes?serverId=${encodeURIComponent(saved[0].id)}`)
    expect(notes.map((row) => row.content)).toContain(initialNote)
    ok('接入主机', '底部保存主机', '刷新重查，仅一台纯 SSH，标签、续费说明和关联运维备忘正确')
  })
  test('手机 FAB · 探针校验与待检测', async ({ signed: page }) => {
    await page.setViewportSize(mobile)
    await button(page, '接入主机').click()
    const form = dialog(page, '接入主机')
    await expect(form.locator('[name="name"]')).toBeVisible()
    ok('手机主机列表', '接入主机', 'FAB 进入同一表单')
    await button(page, '安装探针').click()
    await button(page, '纯 SSH').click()
    await expect(form.locator('[name="username"]')).toBeVisible()
    ok('接入主机', '纯 SSH', '恢复 SSH 连接配置')
    await button(page, '安装探针').click()
    const save = form.getByRole('button', { name: '保存主机' })
    await expect(save).toBeVisible()
    const username = form.locator('[name="username"]')
    await expect(username).toBeVisible()
    await expect(username).toBeDisabled()
    const ssh = form.getByRole('switch', { name: '同时配置 SSH 终端' })
    await ssh.click()
    await expect(username).toBeEnabled()
    await ssh.click()
    await expect(username).toBeDisabled()
    ok('接入主机', '同时配置 SSH 终端', '开启可填 SSH，关闭禁用')
    ok('接入主机', '安装探针', '切换为仅探针接入')
    const name = `探针 ${unique()}`
    const ip = `pending-${unique()}.example.invalid`
    await form.locator('[name="name"]').fill(name)
    await form.locator('[name="ip"]').fill('invalid/path')
    await save.click()
    await expect(form.getByRole('alert')).toContainText('主机名或地址无效')
    await expect(form.locator('[name="name"]')).toHaveValue(name)
    ok('接入主机', '提交无效地址', '校验错误，保留备注名')
    await form.locator('[name="ip"]').fill(ip)
    await form.locator('summary').click()
    const hardware = { cpuCores: '8', memTotal: '16GB', diskTotal: '200GB', cpuModel: '测试型号' }
    for (const [field, value] of Object.entries(hardware)) await form.locator(`[name="${field}"]`).fill(value)
    const [osLabel] = await form.locator('[name="osLabel"]').selectOption({ index: 1 })
    await save.click()
    const install = dialog(page, '安装探针')
    await expect(install).toContainText('待检测')
    ok('接入主机', '保存探针主机', '进入待检测，没有在任何主机执行命令')
    await button(page, '重新检测').click()
    await expect(install).toContainText('尚未收到有效采样')
    ok('安装探针', '重新检测', '无采样时明确提示')
    await button(page, '完成').click()
    await expect(install).toBeHidden()
    await page.reload()
    await expect(button(page, `查看主机 ${name}`)).toBeVisible()
    const saved = (await api<Server[]>(page.request, '/servers')).filter((row) => row.ip === ip)
    expect(saved).toHaveLength(1)
    expect(saved[0]).toMatchObject({ name, mode: 'agent', status: 'pending', ...hardware, cpuCores: 8, osLabel })
    ok('安装探针', '完成', '刷新后列表可见，后端保持待检测及选填硬件与系统')
  })
})


test('切换账号 · 名单、确认与取消', async ({ signed: page, seed }) => {
  const member = await createMember(page, seed)
  await avatar(page)
  const panel = sheet(page)
  const toggle = panel.locator('[data-action="toggle-account-list"]')
  const row = panel.getByText(member.email, { exact: true })
  await expect(row).toBeVisible()
  await toggle.click()
  await expect(row).toBeHidden()
  await toggle.click()
  await expect(row).toBeVisible()
  ok('头像菜单', '收起 / 展开', '再次显示本轮创建的成员')
  await row.click()
  await expect(dialog(page, '切换账号')).toContainText(member.email)
  await button(page, '取消').click()
  expect((await api<Profile>(page.request, '/me')).user.email).toBe(owner.email)
  ok('头像菜单', '切换成员 / 取消', '确认目标正确，取消后保留原账号')
  await panel.locator('[data-page="manage-team"]').click()
  await expect(button(page, `查看成员 ${member.name}`)).toBeVisible()
  ok('头像菜单', '管理团队成员与主机权限', '进入成员名单并可查看测试成员')
})

test('个人信息 · 各编辑器及页脚帮助', async ({ signed: page }) => {
  await subpage(page, '个人信息')
  const panel = sheet(page)
  for (const [label, field] of [['个人资料照片', '头像'], ['邮箱', '邮箱'], ['电话', '电话'], ['审计日志时区', '审计日志时区'], ['语言', '语言'], ['辰林账号密码', '密码']]) {
    await panel.getByText(label, { exact: true }).click()
    const editor = dialog(page, `修改${field}`)
    await expect(editor.locator('input,select').first()).toBeVisible()
    await editor.getByRole('button', { name: '取消' }).click()
    await expect(editor).toBeHidden()
    ok('个人信息', label, `进入修改${field}并取消，未提交`)
  }
  for (const [selector, name] of [['.m-acc-topbar [title="帮助"]', '顶部帮助'], ['.m-acc-bottom-actions [data-action="m-acc-show-help"]', '获取帮助']]) {
    await panel.locator(selector).click()
    await button(page, '知道了').click()
    await expect(panel).toBeVisible()
    ok('个人信息', name, '打开说明并点知道了返回')
  }
  for (const name of ['隐私权', '条款', '帮助', '关于']) {
    await panel.locator('.m-acc-footer-links').getByText(name, { exact: true }).click()
    await button(page, '确定').click()
    await expect(panel).toBeVisible()
    ok('个人信息页脚', name, '打开说明并确认返回')
  }
  await panel.getByText('搜索辰林账号').click()
  await expect(panel.locator('#mAccSearchInput')).toBeFocused()
  ok('个人信息', '搜索辰林账号', '打开并聚焦本页筛选')
})

test('安全性 · 验证器配置入口、联系资料及服务边界', async ({ signed: page }) => {
  await subpage(page, '安全性与登录')
  const panel = sheet(page)
  await expect(panel.getByText('30 天信任设备', { exact: true })).toBeVisible()
  await expect(panel.getByText(/个通行密钥/)).toBeVisible()
  for (const label of ['安全检查', '两步验证']) {
    if (label === '安全检查') await panel.locator('.m-acc-shield-card').click()
    else await panel.getByText(label, { exact: true }).click()
    const hub = dialog(page, '两步验证（2SV）')
    await expect(hub.getByText('通行密钥与生物识别')).toBeVisible()
    await hub.locator('footer').getByRole('button', { name: '关闭' }).click()
    await expect(hub).toBeHidden()
    ok('安全性与登录', label, '打开真实两步验证总控面板并关闭')
  }
  await panel.getByText('安全码（离线可用）', { exact: true }).click()
  const offlineDlg = dialog(page, '离线 10 位安全码')
  await expect(offlineDlg).toContainText('10 位验证码')
  await offlineDlg.getByRole('button', { name: '完成' }).click()
  await expect(offlineDlg).toBeHidden()
  await panel.getByText('身份验证器', { exact: true }).click()
  const totpDlg = dialog(page, '绑定身份验证器（TOTP）')
  await expect(totpDlg.getByLabel('当前密码', { exact: true })).toBeVisible()
  await totpDlg.getByRole('button', { name: '取消' }).click()
  await expect(totpDlg).toBeHidden()
  await panel.getByText('扫描登录', { exact: true }).click()
  const scanDialog = dialog(page, '扫描登录')
  await expect(scanDialog.locator('.m-scan-viewfinder')).toBeVisible()
  await scanDialog.locator('[aria-label="关闭"]').click()
  await expect(scanDialog).toBeHidden()
  ok('安全性与登录', '扫描登录', '打开全屏扫码登录界面并可正常返回关闭')
  for (const [label, title] of [['通行密钥和生物识别', '通行密钥与生物识别'], ['邮箱验证码', '邮箱验证码两步验证'], ['备用验证码', '8 位一次性备用码'], ['30 天信任设备', '30 天信任设备']]) {
    await panel.getByText(label, { exact: true }).click()
    const dlg = dialog(page, title)
    await expect(dlg).toBeVisible()
    await dlg.locator('footer').getByRole('button', { name: '关闭' }).click()
    await expect(dlg).toBeHidden()
    ok('安全性与登录', label, `打开真实「${title}」管理弹窗并关闭`)
  }
  for (const [label, editor] of [['密码', '密码'], ['辅助邮箱', '辅助邮箱'], ['辅助联系人', '辅助邮箱']]) {
    await panel.getByText(label, { exact: true }).click()
    const form = dialog(page, `修改${editor}`)
    await form.getByRole('button', { name: '取消' }).click()
    await expect(form).toBeHidden()
    ok('安全性与登录', label, `进入修改${editor}并取消`)
  }
  await panel.getByText('查看安全性活动').click()
  await expect(panel).toContainText('操作日志')
  await panel.getByRole('button', { name: '返回', exact: true }).click()
  await expect(panel).toContainText('两步验证')
  ok('安全性与登录', '查看安全性活动', '进入日志后返回安全页')
})

test('设备与云同步 · 刷新与设备行', async ({ signed: page }) => {
  await subpage(page, '关联的设备与云同步')
  const panel = sheet(page)
  const device = panel.locator('[data-action="m-acc-sync-inline"]').filter({ hasText: '当前设备' })
  await expect(device.locator('.m-acc-seg-title')).toContainText('个会话')
  const lines = await device.locator('.m-acc-seg-title, .m-acc-seg-val').evaluateAll(nodes =>
    nodes.map(node => Math.round(node.getBoundingClientRect().height / parseFloat(getComputedStyle(node).lineHeight))))
  expect(lines).toEqual([1, 2])
  for (const label of ['同步', '当前设备']) {
    await Promise.all([
      page.waitForResponse(r => r.url().endsWith('/api/v1/me') && r.ok(), { timeout: 4500 }),
      (label === '同步' ? panel.getByRole('button', { name: '同步', exact: true }) : panel.getByText(label, { exact: true })).click(),
    ])
    await expect(panel).toContainText('已刷新账号与主机')
    ok('设备与云同步', label, '收到账号响应并显示刷新结果')
  }
})

test('团队群组 · 成员、邀请入口、停用与恢复共享', async ({ signed: page, seed }) => {
  const member = await createMember(page, seed)
  const panel = sheet(page)
  const status = async () => (await api<{ sharing: boolean }>(page.request, '/members')).sharing
  await management(page)
  await teamBar(page).click()
  await panel.getByText(member.name, { exact: true }).click()
  await expect(dialog(page, '成员权限详情（只读）')).toContainText(member.email)
  await page.keyboard.press('Escape')
  ok('团队群组', '成员行', '详情展示新建测试成员邮箱')
  await panel.locator('[data-action="open-invite-member"]').click()
  await expect(dialog(page, '创建成员账号')).toBeVisible()
  await page.keyboard.press('Escape')
  ok('团队群组', '邀请或创建新成员', '打开创建成员表单；无邮件发送或重发')
  for (const topic of ['团队群组权限', '解散团队说明']) {
    await panel.locator(`[data-topic="${topic}"]`).click()
    await dialog(page, topic).getByRole('button', { name: '知道了' }).click()
    ok('团队群组', `了解详情：${topic}`, '说明可打开并关闭')
  }
  await panel.locator('[data-action="m-acc-confirm-disband-team"]').click()
  await expect(dialog(page, '确认解散团队群组？')).toContainText('不删除')
  await button(page, '取消').click()
  expect(await status()).toBe(true)
  ok('团队群组', '删除团队群组 / 取消', '明确仅停用共享，不删除成员和主机；取消未修改共享')
  for (const [label, confirm, expected] of [['停止共享', '确认停用共享', false], ['恢复向团队共享集群', '确认恢复共享', true]] as const) {
    await panel.getByText(label, { exact: true }).click()
    await button(page, confirm).click()
    await expect.poll(status).toBe(expected)
    await expect(panel.getByText(expected ? '停止共享' : '恢复向团队共享集群', { exact: true })).toBeVisible()
    ok('团队群组', label, `确认后服务端与界面均为${expected ? '共享' : '暂停'}`)
  }
})

test('桌面系统设置 · 八个分类（含桌面专属邮件服务）', async ({ signed: page }) => {
  await page.setViewportSize({ width: 1440, height: 960 })
  await button(page, '系统设置').click()
  for (const [label, title] of [['默认宿主机', '默认部署宿主机'], ['终端偏好', 'Bash 终端'], ['模型供应商', '模型供应商'], ['模型分工', '模型分工'], ['界面与显示', '界面布局'], ['安全与登录', '两步验证'], ['邮件服务', '邮件发信服务'], ['同步与接入', '节点接入']]) {
    const tab = page.getByRole('tab', { name: label })
    await tab.click()
    await expect(tab).toHaveAttribute('aria-selected', 'true')
    await expect(page.locator('.m3-settings-section-title').filter({ hasText: title })).toBeVisible()
    ok('桌面系统设置', label, `已选中并展示${title}`)
  }
  // 手机视口下必须彻底隐藏「邮件服务」配置标签
  await page.setViewportSize(mobile)
  await expect(page.getByRole('tab', { name: '邮件服务' })).toBeHidden()
  ok('手机系统设置', '邮件服务隐藏', '手机端不可见 SMTP 邮件配置')
})


test('横屏 · 连续 Esc 后可重开账号菜单', async ({ signed: page }) => {
  await management(page)
  await page.setViewportSize({ width: 772, height: 368 })
  const panel = sheet(page)
  for (const label of ['个人信息', '安全性与登录', '关联的设备与云同步']) {
    await panel.getByText(label, { exact: true }).click()
    await expect(panel.locator('#mAccSubScroll')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(teamBar(page)).toBeVisible()
  }
  await page.keyboard.press('Escape')
  await expect(manage(page)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
  await button(page, '账号菜单').click()
  await expect(panel).toBeVisible()
  await expect(manage(page)).toBeVisible()
  ok('手机横屏', '连续 Esc', '三项子页逐层返回、关闭后可重开')
})

test('团队群组 · 配额、权限矩阵及运维协同导航', async ({ signed: page, seed }) => {
  const member = await createMember(page, seed)
  const token = await createToken(page, seed)
  await management(page)
  const panel = sheet(page)
  for (const [label, expected] of [['集群可见主机配额', member.name], ['主机权限矩阵与角色细粒度管理', member.name], ['API Token 与自动化凭证', token.name], ['集群变更与运维活动', '操作日志']]) {
    await teamBar(page).click()
    await panel.getByText(label, { exact: true }).click()
    await expect(panel).toContainText(expected)
    await expect(panel.locator('[data-action="m-acc-open-member"]')).toHaveCount(0)
    const back = panel.getByRole('button', { name: '返回', exact: true })
    await back.click()
    if (expected === '操作日志') await back.click()
    await expect(teamBar(page)).toBeVisible()
    ok('团队群组', label, expected === '操作日志' ? '进入操作日志再返回' : expected === token.name ? '进入令牌列表，匹配本轮令牌' : '进入权限列表，匹配本轮成员')
  }
  await teamBar(page).click()
  await panel.locator('[data-action="m-acc-goto-notes"]').click()
  await expect(panel).toHaveCount(0)
  await expect(page.getByLabel('搜索备忘')).toBeVisible()
  ok('团队群组', '主机备忘与运维清单', '关闭账号层并进入备忘列表')
})

test('手机接入 · 表单返回、取消与空提交', async ({ signed: page }) => {
  await page.setViewportSize(mobile)
  const count = (await api<Server[]>(page.request, '/servers')).length
  for (const label of ['关闭', '取消']) {
    await button(page, '接入主机').click()
    const form = dialog(page, '接入主机')
    await form.getByRole('button', { name: '保存主机' }).click()
    await expect(form.locator('[name="name"]')).toBeFocused()
    await form.getByRole('button', { name: label, exact: true }).click()
    await expect(form).toHaveCount(0)
    expect(await api<Server[]>(page.request, '/servers')).toHaveLength(count)
    ok('手机接入', label, '空提交定位备注名，退出未创建主机')
  }
})


test('管理账号 · 权限与设备交叉入口', async ({ signed: page, seed }) => {
  const member = await createMember(page, seed)
  const panel = sheet(page)
  await management(page)
  const back = panel.getByRole('button', { name: '返回', exact: true })
  for (const label of ['角色与所属工作组', '已授权主机范围']) {
    await panel.getByText('个人信息', { exact: true }).click()
    await panel.getByText(label, { exact: true }).click()
    await expect(button(page, `查看成员 ${member.name}`)).toBeVisible()
    await back.click()
    ok('个人信息', label, '管理员可进入权限名单，显示新成员')
  }
  for (const label of ['客户端登录提示', '管理所有设备', '设备分组']) {
    await panel.getByText('安全性与登录', { exact: true }).click()
    if (label === '设备分组') await panel.getByText(/上有 \d+ 个会话/).first().click()
    else await panel.getByText(label, { exact: true }).click()
    await expect(panel.getByText('当前设备', { exact: true })).toBeVisible()
    await back.click()
    ok('安全性与登录', label, '进入已登录设备页，未触发推送')
  }
  await panel.getByText('安全性与登录', { exact: true }).click()
  await expect(panel.getByText(/上有 \d+ 个会话/).first()).toBeVisible()
  await panel.locator('[data-action="m-acc-revoke-other-sessions"]').click()
  await expect(dialog(page, '其他设备会话')).toContainText('没有其他可撤销的会话')
  ok('安全性与登录', '定位并一键下线异常会话', '仅有当前设备时提示无可撤销会话；未执行撤销')
})

test('头像菜单 · 下滑切号与底部导航', async ({ signed: page }) => {
  await page.setViewportSize(mobile)
  const trigger = button(page, '账号菜单')
  await trigger.hover()
  const box = (await trigger.boundingBox())!
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2, box.y + 80, { steps: 6 })
  await page.mouse.up()
  const switcher = dialog(page, '切换账号')
  await expect(switcher).toContainText('重新验证')
  await page.keyboard.press('Escape')
  await expect(switcher).toHaveCount(0)
  ok('手机首页', '头像下滑', '指针下拖进入切换账号，提示需重新验证')
  await avatar(page)
  await sheet(page).getByText('系统设置', { exact: true }).click()
  await expect(page.getByRole('tab', { name: '默认宿主机' })).toBeVisible()
  ok('头像菜单', '系统设置', '显示默认宿主机选项卡')
  await button(page, '主机').click()
  await avatar(page)
  await sheet(page).getByText('备忘录与密码本', { exact: true }).click()
  await expect(page.getByLabel('搜索备忘')).toBeVisible()
  ok('头像菜单', '备忘录与密码本', '展示备忘搜索')
})

test('桌面搜索 · 快捷接入、密码显示与隐藏', async ({ signed: page }) => {
  await page.getByRole('searchbox', { name: '全局搜索' }).click()
  const search = dialog(page, '随处搜索')
  await search.getByRole('combobox').fill('接入新主机')
  await search.getByText('接入新主机', { exact: true }).click()
  const form = dialog(page, '接入主机')
  await expect(form).toBeVisible()
  await expect(search).toBeHidden()
  ok('桌面搜索', '接入新主机', '搜索结果打开接入表单并关闭搜索层')
  await form.locator('.cf-auth-tab[data-mode=password]').click()
  const input = form.locator('[name="password"]')
  await button(page, '显示密码').click()
  await expect(input).toHaveAttribute('type', 'text')
  await button(page, '隐藏密码').click()
  await expect(input).toHaveAttribute('type', 'password')
  ok('接入主机', '显示 / 隐藏密码', '密码框切换明暗文状态，未填凭据')
})

test('同一会话内跨端切换模型、预算与提供商设置', async ({ signed: page }) => {
  await page.setViewportSize({ width: 1440, height: 960 })
  await button(page, '系统设置').click()
  await page.getByRole('tab', { name: '模型分工' }).click()
  await capture(page, 'desktop-routing')
  await button(page, '备忘与凭据整理 使用模型').click()
  await page.locator('.ai-cascade-prov-opt').filter({ hasText: 'DeepSeek' }).hover()
  await page.locator('.ai-cascade-model-opt').filter({ hasText: 'deepseek-reasoner' }).click()
  await button(page, '备忘与凭据整理 思考深度').click()
  await page.getByRole('option', { name: '高', exact: true }).click()
  await button(page, '管理供应商').click()
  await expect(page.locator('.ai-gw-model-row').first()).toBeVisible()
  await capture(page, 'desktop-providers')
  await page.setViewportSize(mobile)
  await page.locator('.m-nav-btn').filter({ hasText: '更多' }).click()
  await page.getByText('默认模型', { exact: true }).click()
  await expect(page.locator('.m-model-pill-trigger').first()).toContainText('deepseek-reasoner')
  await expect(page.locator('.m-model-effort-pill').first()).toContainText('高')
  await capture(page, 'mobile-models')
  await page.locator('.m-model-effort-pill').first().click()
  await page.getByText('最高', { exact: true }).click()
  await page.keyboard.press('Escape')
  await expect(page.locator('.m-model-effort-pill').first()).toContainText('最高')
  await page.locator('.m-model-pill-trigger').first().click()
  await page.getByPlaceholder('输入模型名称搜索').fill('deepseek-chat')
  await page.locator('.m-mpicker-card').first().click()
  await expect(page.locator('.m-model-pill-trigger').first()).toContainText('deepseek-chat')
  await button(page, '返回').click()
  await page.getByText('提供商', { exact: true }).click()
  await capture(page, 'mobile-providers')
  await page.getByPlaceholder('搜索提供商').fill('DeepSeek')
  await page.locator('.m-prov-card .provider-edit').click()
  await capture(page, 'mobile-config')
  await page.getByRole('tab', { name: '模型', exact: true }).click()
  await page.locator('.m-prov-model-row .provider-edit').first().click()
  await capture(page, 'mobile-editor')
  await page.locator('.m-medit-sheet').getByLabel('模型名称').fill('本地显示名称')
  await page.locator('.m-medit-sheet').getByRole('tab', { name: '高级设置' }).click()
  await button(page, '添加提供商重写').click()
  await page.locator('.m-ovr-sheet .m-medit-save-btn').click()
  await expect(page.locator('.m-medit-ovr-summary')).toBeVisible()
  await page.locator('.m-medit-sheet .m-medit-save-btn').click()
  await expect(page.locator('.m-prov-model-row').first()).toContainText('本地显示名称')
  await button(page, '返回').click()
  await button(page, '返回').click()
  await management(page)
  await sheet(page).getByText('提供商', { exact: true }).click()
  await sheet(page).getByPlaceholder('搜索提供商').fill('DeepSeek')
  await sheet(page).locator('.m-prov-card .provider-edit').click()
  await sheet(page).getByRole('tab', { name: '模型', exact: true }).click()
  await expect(sheet(page).locator('.m-prov-model-row').first()).toContainText('本地显示名称')
  await page.keyboard.press('Escape')
  await expect(sheet(page).getByPlaceholder('搜索提供商')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(teamBar(page)).toBeVisible()
})

test('主机备忘 · 模型分工与手动记录入口', async ({ signed: page, seed }) => {
  await page.setViewportSize({ width: 1440, height: 960 })
  await button(page, `查看主机 ${seed.hosts[0].name}`).click()
  await expect(page.locator('.sd-ai-model-strip')).toContainText('整理分工')
  await button(page, 'AI 整理').click()
  await button(page, '手动记录').click()
  await expect(dialog(page, '写备忘')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.locator('.sd-ai-strip-link').click()
  await expect(page.getByRole('tab', { name: '模型分工' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.locator('.ai-role-row').first()).toContainText('备忘与凭据整理')
})
