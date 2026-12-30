import { expect } from '@playwright/test'
import { hostForm } from './account'
import type { Flow } from './flow'

export const desk: Flow = async ({ page: p, ref, shot, frames }) => {
  const nav = (label: string) => p.locator(ref ? '.drawer-item' : '.sidebar nav button').filter({ hasText: label })
  const visible = (selector: string) => expect(p.locator(selector).first()).toBeVisible()
  const dismiss = async (selector: string) => {
    await p.keyboard.press('Escape')
    await expect(p.locator(selector)).toBeHidden()
  }

  const hero = p.locator('.globe-hero')
  await expect(hero).toBeVisible()
  if (await hero.getByText('展开地图').isVisible()) await hero.getByText('展开地图').click()
  for (const [id, label, surface] of [[30, '3D 地球', '三维节点分布'], [31, '2D 地图', '二维节点分布']] as const) {
    const mode = hero.locator('.map-mode-pill').filter({ hasText: label })
    if (!(await mode.evaluate((node) => node.classList.contains('active')))) await mode.click()
    // A WebGL failure switches the app to the flat map. Never record that fallback as the globe.
    const canvas = ref ? '#clusterMapStage canvas' : `.map-surface[aria-label="${surface}"][aria-busy="false"] canvas`
    await expect(p.locator(canvas).first()).toBeVisible({ timeout: 15000 })
    await expect(mode).toHaveClass(/\bactive\b/)
    await shot(id)
  }
  await hero.getByText('收起地图').click()
  await expect(hero).toHaveClass(/is-collapsed/)
  await expect(hero.locator('.globe-canvas-wrap')).toBeHidden()
  const firstHost = p.locator('.surface-card.clickable .server-name-text').first()
  await expect(firstHost).toBeVisible()
  await expect(hero).toContainText('已点亮 13 个国家/地区')
  const regions = p.locator('.globe-region-card')
  await expect(regions).toHaveCount(14)
  await expect(regions.filter({ hasText: '中国香港' })).toContainText('3/3')
  await expect(regions.filter({ hasText: '日本' })).toContainText('1/2')
  await shot(21)

  const drawer = ref ? '#desktopCreateDrawer' : 'dialog.server-onboard'
  await frames([47, 48, 49], () => p.locator(ref ? '.drawer-cta' : '.sidebar .add-host').click(), drawer)
  await expect(p.locator(drawer).locator('.m3-sheet-title, .d-create-head-title').first()).toHaveText('接入主机')
  await shot(27)
  await hostForm(p.locator(drawer), ref, shot, 122)
  await frames([135, 136], () => p.keyboard.press('Escape'), drawer)
  await expect(p.locator(drawer)).toBeHidden()

  const palette = ref ? '#cmdPalette' : 'dialog.search-palette'
  await frames([56, 57, 58], () => p.locator(ref ? '#openCmdPaletteBtn' : '.top-search .kbd').click(), palette)
  await visible(`${palette} input`)
  await shot(28)
  await p.locator(`${palette} input`).fill('skxg')
  await expect(p.locator(palette)).toContainText('司空香港')
  if (!ref) await expect(p.locator(palette).getByText('正在搜索')).toBeHidden()
  await shot(130)
  await p.locator(`${palette} input`).fill('')
  await dismiss(palette)

  const avatar = p.locator('.top-bar .g-avatar-trigger')
  await frames([53, 54, 55], () => avatar.click(), '.account-popover')
  await visible('.account-popover .g-pop-row')
  await shot(29)
  if (ref) await avatar.click()
  else await dismiss('.account-popover')
  await expect(p.locator('.account-popover')).toBeHidden()

  await firstHost.click()
  await visible(ref ? '#desktopContentSheet [data-action="open-new-note"]' : '.server-details .detail-grid')
  if (!ref) await expect(p.getByRole('button', { name: '写备忘', exact: true })).toBeVisible()
  await shot(32)

  await nav('团队与权限').click()
  const member = p.locator(ref ? 'tr [data-action="team-open-member-detail"]' : '.member-card .member-info').first()
  await expect(member).toBeVisible()
  await shot(22)
  if (ref) await p.locator('#desktopContentSheet [data-action="open-invite-member"]').click()
  else await p.getByRole('button', { name: '创建成员账号', exact: true }).click()
  const form = ref ? '#desktopCreateDrawer' : 'dialog.drawer'
  await visible(form)
  await expect(p.locator(form)).toContainText(ref ? '创建成员' : '创建成员账号')
  await shot(33)
  await dismiss(form)
  const sheet = ref ? '#desktopMemberSheet' : 'dialog.member-sheet'
  const sheetTarget = ref ? '#desktopMemberSheetBackdrop' : 'dialog.member-sheet'
  await frames(
    [132, 133, 134],
    () =>
      p
        .locator(ref ? 'tr' : '.member-card')
        .filter({ hasText: '阿哲 · 运维' })
        .locator(ref ? '[data-action="team-open-member-detail"]' : '.member-info')
        .first()
        .click(),
    sheetTarget,
  )
  await visible(sheet)
  const detail = p.locator(sheet)
  await expect(detail.getByText('成员详情', { exact: true })).toBeVisible()
  await expect(detail.getByText('阿哲 · 运维', { exact: true }).first()).toBeVisible()
  await expect(detail.getByRole('checkbox')).toHaveCount(0)
  if (!ref) await expect(detail).toHaveAccessibleName('成员权限详情（只读）')
  await shot(34)
  await dismiss(sheet)

  await nav('Token & API').click()
  await visible(ref ? 'tr[data-row-detail-type="token"]' : '.token-card')
  await shot(23)
  if (ref) await p.locator('#desktopContentSheet [data-action="open-new-token"]').click()
  else await p.getByRole('button', { name: '签发新 Token', exact: true }).click()
  await visible(form)
  await expect(p.locator(form)).toContainText(ref ? '新建访问令牌' : '签发新 Token')
  await shot(36)
  await dismiss(form)

  await nav('操作日志').click()
  await visible(ref ? 'tr[data-row-detail-type="log"]' : '.audit-page tbody tr')
  await shot(24)
  await nav('系统设置').click()
  await visible('.d-settings-grid .d-settings-host-card')
  await shot(25)
  await p.getByRole('tab', { name: '安全与登录' }).click()
  await expect(p.locator('.m3-settings-section-title').filter({ hasText: '两步验证与安全中心' })).toBeVisible()
  if (!ref) await expect(p.getByRole('button', { name: /开启两步验证|关闭两步验证/ })).toBeVisible()
  await shot(162)
  await p.getByRole('tab', { name: '邮件服务' }).click()
  await expect(p.locator('.m3-settings-section-title').filter({ hasText: '邮件发信服务（SMTP）' })).toBeVisible()
  await shot(163)
  await p.getByRole('tab', { name: '默认宿主机' }).click()
  await visible('.d-settings-grid .d-settings-host-card')

  // Load the lazy terminal module on both sides before measuring a warm navigation.
  await nav('Bash 终端').click()
  await visible('.d-term-workbench .d-term-sidebar')
  await nav('系统设置').click()
  await visible('.d-settings-grid .d-settings-host-card')
  await frames([41, 42, 43], () => nav('Bash 终端').click(), ref ? '#desktopBashTopBar' : '.term-top')
  await visible('.d-term-workbench:not(.sidebar-collapsed) .d-term-sidebar')
  await shot(26)
  const picker = ref ? '.d-term-picker-card' : 'dialog.terminal-picker'
  const pickerTarget = ref ? '.d-term-picker-backdrop' : 'dialog.terminal-picker'
  await frames(
    [137, 138],
    () =>
      p
        .locator(ref ? '#desktopBashBarActions [data-action="d-term-open-picker"]' : '.term-top [aria-label="新建终端标签"]')
        .click(),
    pickerTarget,
  )
  await visible(`${picker} input`)
  await visible(`${picker} .d-term-picker-list${ref ? '' : '[aria-busy="false"]'}`)
  await shot(35)
  await dismiss(picker)
  const toggle = p.locator(ref ? '#desktopTermSidebarToggleBtn' : '.term-top [aria-label="收起主机栏"]')
  await frames([50, 51, 52], () => toggle.click(), '.d-term-sidebar')
  await visible('.d-term-workbench.sidebar-collapsed')
}

export const phone: Flow = async ({ page: p, ref, shot, frames, reset }) => {
  const tab = (label: string) => p.locator('.m-nav-btn').filter({ hasText: label })
  const cards = p.locator(ref ? '.m-card[data-action="m-open-server-detail"]' : '.mobile-host')
  const first = cards.first()
  await expect(first.locator('.m-compact-net')).toBeVisible()
  await shot(89)
  const mSearch = p.locator(ref ? '#mobileSearchInput' : '.m-search-wrap input')
  await mSearch.fill('skxg')
  await expect(cards.filter({ hasText: '司空香港' })).toBeVisible()
  await expect(cards).toHaveCount(1)
  if (!ref) await expect(p.getByText('正在搜索')).toBeHidden()
  await expect(p.locator('.m-cross-panel')).toContainText('全局命中')
  await shot(131)
  await mSearch.fill('')
  await expect(cards.nth(1)).toBeVisible()
  await p.locator(ref ? '#mobileListMenuBtn' : '.m-search-wrap [aria-label="主机筛选"]').click()
  const filters = p.locator(ref ? '#mobileListMenu' : 'dialog[aria-label="主机管理"]')
  await expect(filters.getByText('主机状态', { exact: true })).toBeVisible()
  await shot(82)
  await filters.getByRole('button', { name: '关闭菜单' }).click()
  await expect(filters).toBeHidden()

  await first.locator('[aria-label="展开详细数据"]').click()
  await expect(first.locator('[aria-label="收起详细数据"]')).toBeVisible()
  await shot(80)
  await first.locator('.server-name-text').click()
  const details = p.locator(ref ? '#mobileContentArea' : '.server-details')
  await expect(details.locator(ref ? '[data-action="open-new-note"]' : '.notes').filter({ hasText: '写备忘' })).toBeVisible()
  await shot(81)
  await reset()
  await expect(first.locator('.m-compact-net')).toBeVisible()
  await p.locator('#mobileAvatarTrigger').click()
  await expect(p.locator('#mobileAccountSheet.open .m-acc-manage-bar')).toBeVisible()
  await expect(p.locator('#mobileAccountSheet [data-action="switch-user"]').first()).toBeVisible()
  await shot(79)
  await p.locator('#mobileAccountSheet [data-action="close-mobile-account"]').click()
  await expect(p.locator('#mobileAccountSheet.open')).toBeHidden()

  await tab('Agent').click()
  await expect(p.locator('.m-agent-placeholder')).toBeVisible()
  await shot(86)
  await tab('更多').click()
  const more = p.locator('.m-scroller md-list-item')
  await expect(more.filter({ hasText: '团队成员与主机权限' })).toBeVisible()
  await shot(88)
  for (const [id, link, title, list] of [
    [83, '操作日志 (Logs)', '操作日志', '.mobile-audit .m3-kv-card'],
    [84, '团队成员与主机权限', '团队与权限', '.m-team-card'],
    [85, 'API Tokens & 权限范围', '令牌管理', '.m-token-card'],
  ] as const) {
    await more.filter({ hasText: link }).click()
    if (ref) await expect(p.locator('#mobileSubHeaderText')).toContainText(title)
    else await expect(p.locator(list).first()).toBeVisible()
    await shot(id)
    await tab('更多').click()
    await expect(more.filter({ hasText: link })).toBeVisible()
  }

  const screen = ref ? '.phone-screen' : '.shell'
  await frames([139, 140, 141, 142], () => more.filter({ hasText: '提供商' }).click(), screen)
  await expect(p.locator('.m-prov-card').first()).toBeVisible()
  await frames([146, 147], () => p.locator('.m-prov-card').first().locator(ref ? '.m-prov-card-main' : '.provider-edit').click(), '#mobileContentArea')
  await expect(p.locator('.m-prov-tabs')).toBeVisible()
  await frames([148, 149], () => p.locator('#mobileSubTitleWrap [aria-label="返回"]').click(), '#mobileContentArea')
  await expect(p.locator('.m-prov-card').first()).toBeVisible()
  await frames([143, 144, 145], () => p.locator('#mobileSubTitleWrap [aria-label="返回"]').click(), screen)
  await expect(more.filter({ hasText: '团队成员与主机权限' })).toBeVisible()

  await frames([150, 151], () => more.filter({ hasText: '团队成员与主机权限' }).click(), screen)
  await expect(p.locator(ref ? '#mobileSubHeaderText' : '.m-team-card').first()).toBeVisible()
  await frames([152, 153], () => p.locator('#mobileSubTitleWrap [aria-label="返回"]').click(), screen)
  await expect(more.filter({ hasText: '团队成员与主机权限' })).toBeVisible()

  // Enter from the hosts tab, not Agent (which has a different header animation).
  await tab('主机').click()
  await expect(first.locator('.m-compact-net')).toBeVisible()
  await frames([97, 98, 99, 100], () => tab('Bash').click(), '.bash-entering #mobileAvatarTrigger')
  await expect(p.locator('.m-search-wrap.bash-mode .m-bash-cmd-bar')).toBeVisible()
  await expect(p.locator('.m-term-empty')).toBeVisible()
  await shot(87)
  await frames([103, 104, 105], () => p.locator('.m-bash-cmd-bar').click(), '.m-term-overlay.anim-newconn')
  const connections = p.locator('.m-term-overlay')
  await expect(connections.locator('.m-term-quickbar input')).toBeVisible()
  await frames([106, 107], () => connections.locator('.m-newconn-top [aria-label="返回"]').click(), '.m-term-overlay.anim-newconn-out')
  await expect(connections).toBeHidden()
  await frames([94, 95, 96], () => tab('主机').click(), '.bash-leaving #mobileAvatarTrigger')
  await expect(first.locator('.m-compact-net')).toBeVisible()
}
