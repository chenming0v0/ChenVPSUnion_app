import { expect, type Locator } from '@playwright/test'
import type { Flow } from './flow'

// Scroll through the live form. Leave both credentials and the SSH fingerprint blank.
export async function hostForm(form: Locator, ref: boolean, shot: (id:number) => Promise<void>, start: number) {
  const password = form.locator(ref ? '#srvSshPwdField' : 'input[type="password"]')
  const host = form.locator(ref ? '#srvNameField' : 'input[name="name"]')
  await host.fill('东京测试节点')
  await form.locator(ref ? '#srvAuthTabs [data-mode="password"]' : '.cf-auth-tab[data-mode="password"]').click()
  await expect(password).toBeVisible()
  await shot(start)
  const probe = form.locator(ref ? '#srvAgentTabs [data-mode="agent"]' : '.cf-agent-card[data-mode="agent"]')
  await probe.click()
  if (ref) await expect(form.locator('#srvAgentImpactBox')).toBeVisible()
  else await expect(probe).toHaveClass(/active/)
  await shot(start + 1)
  await form.locator('summary').press('Enter')
  await expect(form.locator(ref ? 'details.tf-details' : 'details.cf-collapsible')).toHaveAttribute('open','')
  const tag = form.locator(ref ? '#srvTagField' : '[name="tag"]')
  await tag.fill('东京')
  await expect(tag).toHaveValue('东京')
  await shot(start + 2)
  const note = form.locator(ref ? '#srvNoteField' : '[name="initialNote"]')
  await note.fill('巡检：确认节点与到期时间')
  await expect(note).toHaveValue('巡检：确认节点与到期时间')
  // In the reference, flex layout collapses the open details pane to its borders.
  // Test the note value separately, not as another copy of the same screenshot.
  const ssh = form.locator(ref ? '#srvAgentTabs [data-mode="ssh-only"]' : '.cf-agent-card[data-mode="ssh-only"]')
  await ssh.click()
  await expect(ssh).toHaveClass(/active/)
  await expect(password).toBeVisible()
  await form.locator(ref ? '#srvAuthTabs [data-mode="key"]' : '.cf-auth-tab[data-mode="key"]').click()
  await expect(password).toBeHidden()
  await expect(host).toHaveValue('东京测试节点')
  await host.focus()
  await expect(host).toBeInViewport()
  await shot(start + 3)
}

export const account: Flow = async ({ page, ref, shot, frames }) => {
  const sheet = page.locator(ref ? '#mobileAccountSheet.open' : '#mobileAccountSheet')
  const manage = sheet.locator('.m-acc-manage-bar')
  const strip = sheet.locator('.m-acc-team-strip')
  const back = sheet.locator('.m-acc-topbar').locator('[title="返回"], [aria-label="返回"]').first()
  if (!ref) {
    // 预热懒加载的 MobileAccount 分包，避免首次点击在时钟冻结期间卡在 Suspense。
    await page.locator('#mobileAvatarTrigger').click()
    await expect(manage).toBeVisible()
    await sheet.locator('[data-action="close-mobile-account"]').click()
    await expect(sheet).toBeHidden()
  }
  await frames([154, 155], () => page.locator('#mobileAvatarTrigger').click(), '#mobileAccountSheet')
  await expect(manage).toContainText('管理')
  const toggle = sheet.locator('[data-action="toggle-account-list"]')
  const member = sheet.locator('[data-action="switch-user"]').first()
  await expect(member).toBeVisible()
  await toggle.click()
  await expect(member).toBeHidden()
  await expect(sheet.locator('[data-action="open-login-modal"]')).toBeVisible()
  await shot(126)
  await toggle.click()
  await expect(member).toBeVisible()
  await manage.click()
  await expect(strip).toContainText(/团队成员（\d+ 人）/)
  await expect(sheet).toContainText(/已签发 \d+ 枚/)
  await expect(sheet).toContainText(/已记录 \d+ 条/)
  await expect(sheet.locator('.m-acc-menu-item')).toHaveCount(8)
  await shot(108)
  await frames(
    [158, 159],
    () => sheet.locator('.m-acc-menu-item').filter({ hasText: '提供商' }).click(),
    '#mobileAccountSheet',
  )
  await expect(sheet.locator('.m-prov-card').first()).toBeVisible()
  await expect(sheet.locator('.m-acc-exit-layer')).toHaveCount(0)
  await frames([160, 161], () => back.click(), '#mobileAccountSheet')
  await expect(strip).toBeVisible()
  await expect(sheet.locator('.m-acc-exit-layer')).toHaveCount(0)
  for (const [id, link, title] of [
    [109, '团队成员', '团队群组'], [110, '团队与主机权限分配', '团队与权限'],
    [111, 'API Token 与访问凭证', '令牌管理'], [112, '个人信息', '个人信息'],
    [113, '安全性与登录', '安全性与登录'], [114, '操作与安全日志', '操作日志'],
    [115, '关联的设备与云同步', '关联的设备与云同步'],
  ] as const) {
    await (id === 109 ? strip : sheet.locator('.m-acc-menu-item').filter({hasText:link})).click()
    await expect(sheet.locator('.m-acc-title,.m-acc-page-h1').filter({hasText:title}).first()).toBeAttached()
    if ([110,111,114].includes(id)) await expect(sheet.locator('.m3-kv-card,.m-team-card,.m-token-card').first()).toBeVisible()
    else await expect(sheet.locator('.m-acc-seg-item').first()).toBeVisible()
    // 子页动画结束后还有一段退场层保留时间，等两端都卸载旧页再采集静态画面。
    await expect(sheet.locator('.m-acc-exit-layer')).toHaveCount(0)
    if (id === 115 && !ref) {
      const title = sheet.locator('.m-acc-seg-item[data-action="m-acc-sync-inline"] .m-acc-seg-title').first()
      await expect(title).toContainText('个会话')
      expect(await title.evaluate(el => el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight))).toBeLessThan(1.1)
    }
    await shot(id)
    if (id === 112) {
      await sheet.locator('.m-acc-topbar [title="搜索账号设置"], .m-acc-topbar [aria-label="搜索账号设置"]').first().click()
      const search = sheet.locator('.m-acc-search-strip input')
      await search.fill('姓名')
      await expect(search).toHaveValue('姓名')
      await expect(sheet.locator('.m-acc-seg-item:visible')).toHaveCount(1)
      await shot(116)
    }
    if (id === 113) {
      await sheet.locator('[data-action="m-acc-scan-login"]').click()
      const scanOverlay = ref ? page.locator('#mobileScanOverlay.open') : page.getByRole('dialog', { name: '扫描登录' })
      await expect(scanOverlay).toBeVisible()
      await shot(129)
      if (ref) await scanOverlay.locator('[data-action="m-scan-close"]').click()
      else await scanOverlay.locator('[data-action="m-scan-close"], [aria-label="关闭"], [aria-label="关闭扫描"], button:has-text("取消")').first().click()
      await expect(scanOverlay).toBeHidden()
    }
    await back.click()
    if (!ref && id === 114) {
      await expect(sheet.locator('.m-acc-page-h1')).toContainText('安全性与登录')
      await back.click()
    }
    await expect(strip).toBeVisible()
  }
  await frames(
    [156, 157],
    () => sheet.locator('[data-action="close-mobile-account"]').click(),
    '#mobileAccountSheet',
  )
  await expect(sheet).toBeHidden()
  await page.locator('#mobileAvatarTrigger').click()
  await expect(manage).toBeVisible()
  await sheet.getByText('接入更多主机', {exact:true}).click()
  await expect(sheet).toBeHidden()
  const form = ref ? page.locator('#mobileCreateBackdrop.open #mobileCreateDrawer') : page.getByRole('dialog', { name: '接入主机' })
  await expect(form.locator('.d-create-head-title, .m3-sheet-title')).toHaveText('接入主机')
  if (ref) {
    await expect(form.locator('[data-mode="key"]')).toHaveClass(/active/)
    await expect(form.locator('[data-mode="ssh-only"]')).toHaveClass(/active/)
  } else {
    await expect(form.locator('[data-mode="key"]')).toHaveAttribute('aria-pressed', 'true')
    await expect(form.locator('[data-mode="ssh-only"]')).toHaveAttribute('aria-pressed', 'true')
  }
  await shot(117)
  await hostForm(form, ref, shot, 118)
}
