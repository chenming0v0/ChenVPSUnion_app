import { api, button, createMember, dialog, expect, mobile, test, unique } from './fixtures'
import type { AccessList, Group, User } from '../src/api/types'

test('工作组管理 · 双端新建、重命名、分配成员、筛选、批量调整与迁移删除', async ({ signed: page, seed }) => {
  const member = await createMember(page, seed)
  const suffix = unique()
  const createdName = `运维分组 ${suffix}`
  const renamedName = `核心生产 ${suffix}`
  const mobileGroupName = `移动临时组 ${suffix}`

  await page.setViewportSize({ width: 1440, height: 960 })
  await button(page, '团队与权限').click()
  await button(page, '工作组管理').click()

  const drawer = dialog(page, '工作组管理')
  await drawer.getByRole('button', { name: '新建工作组' }).click()
  await drawer.getByLabel('新工作组名称').fill(createdName)
  await drawer.getByLabel('新工作组说明').fill('生产节点与容器运维')
  await drawer.getByRole('button', { name: '确认创建' }).click()

  const card = drawer.getByRole('article', { name: `工作组 ${createdName}` })
  await expect(card).toBeVisible()
  await expect(card).toContainText('生产节点与容器运维')
  await expect(card).toContainText('0 人')

  // 编辑名称与说明
  await card.getByRole('button', { name: '编辑' }).click()
  const editForm = drawer.getByRole('form', { name: `编辑工作组 ${createdName}` })
  await editForm.getByLabel('编辑工作组名称').fill(renamedName)
  await editForm.getByLabel('编辑工作组说明').fill('已更新的工作组说明')
  await editForm.getByRole('button', { name: '保存修改' }).click()

  const renamedCard = drawer.getByRole('article', { name: `工作组 ${renamedName}` })
  await expect(renamedCard).toBeVisible()
  await expect(renamedCard).toContainText('已更新的工作组说明')

  // 分配成员进入该工作组
  await renamedCard.getByRole('button', { name: '分配成员' }).click()
  await renamedCard.getByRole('checkbox', { name: `移入 ${member.name}` }).click()
  await renamedCard.getByRole('button', { name: '移入所选成员' }).click()
  await expect(renamedCard).toContainText('1 人')
  await expect(renamedCard).toContainText(member.name)

  // 从工作组直接筛选成员列表
  await renamedCard.getByRole('button', { name: '筛选成员' }).click()
  await expect(drawer).toHaveCount(0)
  const table = page.getByRole('table', { name: '团队成员' })
  await expect(table.locator('tbody tr')).toHaveCount(1)
  await expect(table).toContainText(member.name)
  await expect(table).toContainText(renamedName)

  // 批量调整工作组（迁回 seed.group）
  await table.getByRole('checkbox', { name: `选择 ${member.name}` }).click()
  await button(page, '批量操作').click()
  await button(page, '批量调整工作组').click()
  const moveDialog = dialog(page, '批量调整工作组')
  await moveDialog.getByLabel('目标工作组').selectOption(seed.group.id)
  await moveDialog.getByRole('button', { name: '确认调整' }).click()
  await button(page, '重置').click()

  // 再次把成员移入新组并执行带迁移的删除
  await button(page, '工作组管理').click()
  const drawerAgain = dialog(page, '工作组管理')
  const targetCard = drawerAgain.getByRole('article', { name: `工作组 ${renamedName}` })
  await targetCard.getByRole('button', { name: '分配成员' }).click()
  await targetCard.getByRole('checkbox', { name: `移入 ${member.name}` }).click()
  await targetCard.getByRole('button', { name: '移入所选成员' }).click()
  await expect(targetCard).toContainText('1 人')

  await targetCard.getByRole('button', { name: '删除' }).click()
  const delConfirm = dialog(page, `删除工作组「${renamedName}」`)
  await expect(delConfirm).toContainText(member.name)
  await delConfirm.getByLabel('成员迁移至').selectOption(seed.group.id)
  await delConfirm.getByRole('button', { name: '确认删除' }).click()
  await expect(targetCard).toHaveCount(0)
  await drawerAgain.getByRole('button', { name: '关闭' }).first().click()

  const { items } = await api<AccessList<User>>(page.request, '/members')
  expect(items.find((u) => u.id === member.id)?.groupId).toBe(seed.group.id)

  // 手机端：点击头部工作组标签打开管理抽屉，新建并删除空工作组
  await page.setViewportSize(mobile)
  await page.getByRole('button', { name: /^工作组 \d+$/ }).click()
  const mobileDrawer = dialog(page, '工作组管理')
  await mobileDrawer.getByRole('button', { name: '新建工作组' }).click()
  await mobileDrawer.getByLabel('新工作组名称').fill(mobileGroupName)
  await mobileDrawer.getByRole('button', { name: '确认创建' }).click()
  const mobileCard = mobileDrawer.getByRole('article', { name: `工作组 ${mobileGroupName}` })
  await expect(mobileCard).toBeVisible()
  await mobileCard.getByRole('button', { name: '删除' }).click()
  await dialog(page, `删除工作组「${mobileGroupName}」`).getByRole('button', { name: '确认删除' }).click()
  await expect(mobileCard).toHaveCount(0)

  const groupsAfter = await api<Group[]>(page.request, '/groups')
  expect(groupsAfter.some((g) => g.name === renamedName || g.name === mobileGroupName)).toBe(false)
})
