import { expect } from '@playwright/test'
import type { Flow } from './flow'

export const mobileDocker: Flow = async ({ page: p, ref, shot, frames }) => {
  // The prototype renders a separate desktop view even at a mobile viewport.
  const main = p.locator(ref ? '#mobileContentArea' : '.m-docker')
  const panel = ref ? '#mobileListMenu .m-menu-panel' : '.m-docker .m-menu-panel'
  const drawer = p.locator(panel)
  const trigger = p.locator('.m-menu-trigger[aria-label^="Docker 管理"]')
  const cluster = main.locator('.dk-scope-btn').filter({ hasText: '全局集群' })
  const single = main.locator('.dk-scope-btn').filter({ hasText: '单机' })
  const nginx = 'nginx-proxy-manager'
  const grid = main.locator('.dk-container-card').filter({ hasText: nginx })
  const choose = async (selector: string, label: string) => {
    await trigger.click()
    await drawer.locator(selector).filter({ hasText: label }).click()
    await expect(drawer).toBeHidden()
  }

  await p.locator('.m-nav-btn').filter({ hasText: 'Docker' }).click()
  await expect(cluster).toHaveClass(/\bactive\b/)
  await expect(grid.locator('.status-pill')).toHaveText('运行中')
  // The prototype seeds two checked containers. Compare the ordinary, unselected grid.
  const clear = main.locator('.dk-batch-clear')
  if (ref && (await clear.isVisible())) await clear.click()
  await expect(main.locator('.dk-batch-bar')).toBeHidden()
  await expect(grid.locator('.dk-metrics-foot')).toBeVisible()
  await shot(63)

  await frames([101, 102], () => trigger.click(), panel)
  await expect(drawer.locator('.dk-subtab.active')).toContainText('全集群容器')
  await expect(drawer.locator('.dk-filter-pill.active')).toContainText('全部')
  await expect(drawer.locator('.dk-view-btn.active')).toContainText('网格')
  await shot(60)
  await drawer.locator('.dk-filter-pill').filter({ hasText: '运行中' }).click()
  await expect(drawer).toBeHidden()
  await expect(trigger).toHaveAttribute('aria-label', /运行中$/)
  await expect(grid).toBeVisible()
  await expect(main.locator('.dk-container-card .status-pill').filter({ hasNotText: '运行中' })).toHaveCount(0)
  await shot(62)
  await choose('.dk-filter-pill', '全部')
  await expect(trigger).toHaveAttribute('aria-label', /全集群容器$/)

  // Host grouping differs. Locate the same container at the top without auto-scrolling to row four.
  const search = p.locator(ref ? '#mobileSearchInput' : '[aria-label="搜索 Docker"]')
  await search.fill(nginx)
  await expect(main.locator('.dk-container-card')).toHaveCount(1)
  await grid.locator('.dk-more-btn').click()
  const inspect = grid.locator('.dk-action-menu .dk-menu-item').filter({ hasText: '查看详情' })
  await expect(inspect).toBeVisible()
  await expect(grid.locator('.dk-menu-item span')).toHaveText([
    '进入终端 (Exec)', '停止', '重启', '强制停止', '暂停', '查看日志', '查看详情', '删除容器',
  ])
  if (!ref) await expect(main.locator('.docker-unavailable:visible')).toHaveCount(0)
  await shot(68)
  await inspect.click()
  await expect(main.locator('.dk-detail-name')).toHaveText(nginx)
  await expect(main.locator('.is-mobile-detail .dk-subtab.active')).toContainText('概览')
  await expect(main.locator('.dk-detail-metrics')).toBeVisible()
  await shot(71)
  const more = main.locator('.dk-detail-more-wrap .dk-more-btn')
  await more.click()
  await expect(main.locator('.dk-detail-menu .dk-menu-item span')).toHaveText(['暂停容器', '强制停止', '删除容器'])
  await shot(59)
  await more.click()
  await expect(main.locator('.dk-detail-menu')).toBeHidden()
  await main.locator('.is-mobile-detail .dk-subtab').filter({ hasText: '终端' }).click()
  await expect(main.locator('.dk-term-hub-list .dk-term-sess-card').first()).toBeVisible()
  await expect(main.locator('.is-mobile-detail .dk-subtab.active')).toContainText('终端')
  await shot(61)
  await main.locator('.dk-detail-nav [aria-label="返回"]').click()

  await search.fill('')
  await expect(main.locator('.dk-container-card').nth(1)).toBeVisible()
  await choose('.dk-view-btn', '列表')
  await expect(main.locator('.dk-list-row .dk-name').filter({ hasText: nginx })).toBeVisible()
  await shot(67)
  await choose('.dk-view-btn', '网格')
  await expect(grid).toBeVisible()
  await single.click()
  await expect(single).toContainText('单机 ·')
  await single.click()
  await expect(drawer.locator('.m-menu-hosts[open] .dk-host-pill.active')).toBeVisible()
  if (!((await drawer.locator('.m-menu-hosts[open] .dk-host-pill.active').textContent()) ?? '').includes('司空香港')) {
    await drawer.locator('.m-menu-hosts[open] .dk-host-pill').filter({ hasText: '司空香港' }).click()
    await expect(drawer).toBeHidden()
    await single.click()
  }
  await expect(drawer.locator('.m-menu-hosts[open] .dk-host-pill.active')).toContainText('司空香港')
  await shot(64)
  await drawer.getByRole('button', { name: '关闭菜单' }).click()
  await cluster.click()
  await expect(cluster).toHaveClass(/\bactive\b/)
  await expect(grid).toBeVisible()

  for (const [tab, title, field, closed, opened] of [
    ['全集群镜像', '镜像', '完整镜像', 65, 66],
    ['全集群网络', '网络', '网络名', 69, 70],
    ['全集群存储卷', '存储卷', '卷名', 77, 78],
    ['仓库地址簿', '仓库', '仓库地址', 72, 73],
    ['全集群 Docker 状态', '主机', '主机名', 74, 75],
  ] as const) {
    await choose('.dk-subtab', tab)
    const section = main.locator(`.m-dk-resources[aria-label="${title}列表"]`)
    const card = section.locator('.m-dk-resource').first()
    await expect(card.locator('summary')).toBeVisible()
    await expect(section.locator('.m-dk-resource[open]')).toHaveCount(0)
    await shot(closed)
    await card.locator('summary').click()
    await expect(card.locator('.m-dk-detail').getByText(field, { exact: true })).toBeVisible()
    await shot(opened)
  }

  await main.locator('.m-dk-resource[open] .m-dk-btn').filter({ hasText: '单机设置' }).click()
  await expect(single).toHaveClass(/\bactive\b/)
  await expect(main.locator('.dk-settings-grid.is-mobile')).toContainText('Docker Hub 镜像加速')
  await shot(76)
}
