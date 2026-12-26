import { expect } from '@playwright/test'
import type { Flow } from './flow'

export const desktopDocker: Flow = async ({ page: p, ref, shot, frames }) => {
  const root = ref ? '#desktopContentSheet' : '.desktop-docker'
  const main = p.locator(root)
  const name = 'nginx-proxy-manager'
  const grid = main.locator('.dk-container-card').filter({ hasText: name })
  const row = main.locator('.dk-list-row').filter({ hasText: name })
  const clear = main.locator('.dk-batch-clear')
  const cluster = main.locator('.dk-scope-btn').filter({ hasText: '全局集群' })
  const tabs = main.locator('[aria-label="Docker 功能模块"] .dk-subtab')
  const choose = async (label: string) => {
    const tab = tabs.filter({ hasText: label })
    await tab.click()
    await expect(tab).toHaveAttribute('aria-pressed', 'true')
    await expect(main.locator('.dk-card-grid > .dk-card').first()).toBeVisible()
  }

  await p.locator(ref ? '.drawer-item[data-tab="docker"]' : '.sidebar button[aria-label="Docker 批量"]').click()
  await expect(cluster).toHaveClass(/\bactive\b/)
  await expect(tabs.filter({ hasText: '全集群容器' })).toHaveAttribute('aria-pressed', 'true')
  await expect(grid.locator('.status-pill')).toHaveText('运行中')
  // The prototype starts with a batch selection; the baseline must be unselected.
  if (ref && (await clear.isVisible())) await clear.click()
  await expect(main.locator('.dk-batch-bar')).toBeHidden()
  await expect(main.locator('.dk-filter-pill.active')).toContainText('全部')
  await p.mouse.move(0, 0)
  await shot(0)

  const title = ref ? '[data-action="docker-inspect"][data-id="c-01"]' : `[aria-label="查看容器 ${name}"]`
  const target = `${root} .dk-container-card:has(.dk-title-clickable${title})`
  await expect(p.locator(target).locator('.dk-name')).toHaveText(name)
  await frames([44, 45, 46], () => grid.hover(), target)

  const more = grid.locator('.dk-more-btn')
  await more.click()
  await expect(grid.locator('.dk-menu-item span')).toHaveText([
    '进入终端 (Exec)', '停止', '重启', '强制停止', '暂停', '查看日志', '查看详情', '删除容器',
  ])
  await shot(1)
  await more.click()
  await expect(main.locator('.dk-action-menu')).toBeHidden()
  await main.locator('.dk-view-btn').filter({ hasText: '列表' }).click()
  await expect(row).toBeVisible()
  await expect(main.locator('.dk-list-head')).toContainText('端口映射')
  await shot(2)
  await row.locator('.dk-col-check md-checkbox').click()
  await expect(row).toHaveClass(/\bis-selected\b/)
  await expect(main.locator('.dk-batch-bar')).toBeVisible()
  await shot(3)
  await clear.click()
  await expect(main.locator('.dk-batch-bar')).toBeHidden()
  await main.locator('.dk-view-btn').filter({ hasText: '网格' }).click()
  await main.locator('.dk-filter-pill').filter({ hasText: '运行中' }).click()
  await expect(main.locator('.dk-filter-pill.active')).toContainText('运行中')
  await expect(grid).toBeVisible()
  await expect(main.locator('.dk-container-card .status-pill').filter({ hasNotText: '运行中' })).toHaveCount(0)
  await shot(4)
  await main.locator('.dk-filter-pill').filter({ hasText: '全部' }).click()
  await grid.locator('.dk-title-clickable').click()
  await expect(main.locator('.dk-detail-name')).toHaveText(name)
  await expect(main.locator('.dk-detail-grid')).toContainText('实时资源与端口')
  await shot(5)
  await main.locator('.dk-subtab').filter({ hasText: '环境变量与挂载' }).click()
  await expect(main.locator('.dk-env-list .dk-env-row').first()).toBeVisible()
  await expect(main.locator('.dk-mount-list .dk-mount-item').first()).toBeVisible()
  await shot(6)
  await main.locator('.dk-subtab').filter({ hasText: '容器终端' }).click()
  await expect(main.locator('.dk-term-hub-list')).toContainText(`docker exec -it ${name}`)
  await shot(7)
  await main.locator('.dk-subtab').filter({ hasText: '实时日志' }).click()
  await expect(main.locator('.dk-log-panel .dk-log-msg').filter({ hasText: 'metrics reported' })).toBeVisible()
  await shot(8)
  await main.locator('.dk-detail-nav .dk-icon-btn[aria-label="返回"]').click()
  await expect(grid).toBeVisible()
  await main.locator('.dk-scope-btn').filter({ hasText: '按单机管理' }).click()
  await main.locator('.dk-host-pill').filter({ hasText: '家里nas' }).click()
  await expect(main.locator('.dk-host-pill.active .dk-host-name')).toHaveText('家里nas')
  await expect(main.locator('.dk-container-card .dk-host-tag').first()).toContainText('家里nas')
  await shot(9)
  await cluster.click()
  await expect(cluster).toHaveClass(/\bactive\b/)
  await expect(main.locator('.dk-host-pill')).toHaveCount(0)

  const resources = ['全集群镜像', '全集群网络', '全集群存储卷', '仓库地址簿', '全集群 Docker 状态']
  for (const [i, label] of resources.entries()) {
    await choose(label)
    await shot(10 + i)
  }

  // Open each form from its own resource tab, inspect the heading, and dismiss without submitting.
  const drawer = p.locator(ref ? '#desktopCreateBackdrop.open #desktopCreateDrawer' : 'dialog.panel[open]')
  const forms = [
    ['全集群容器', '创建容器', ref ? '新建容器' : '创建新 Docker 容器'],
    ['全集群镜像', '拉取镜像', ref ? '拉取镜像' : '拉取 Docker 镜像'],
    ['全集群网络', '新建网络', '新建网络'],
    ['仓库地址簿', '添加仓库', ref ? '添加镜像仓库' : '添加仓库'],
    ['全集群存储卷', '新建存储卷', '新建存储卷'],
    ['全集群 Docker 状态', '批量配置加速源', '批量配置加速源'],
  ]
  const titleSel = '.d-create-head-title, .m3-sheet-title'
  for (const [i, [module, action, title]] of forms.entries()) {
    await choose(module)
    await main.locator('md-filled-button, .dk-mirror-entry').filter({ hasText: action }).click()
    await expect(drawer.locator(titleSel)).toHaveText(title)
    await expect(drawer).toBeInViewport()
    await shot(15 + i)
    if (ref) await drawer.locator('[data-action="close-create-form"]').first().click()
    else await p.keyboard.press('Escape')
    await expect(drawer).toBeHidden()
  }
}
