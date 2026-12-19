import { api, button, dialog, expect, test, unique } from './fixtures'
import type { Note } from '../src/api/types'

test('备忘 · 同一主机内搜索定位、版本冲突与删除', async ({ signed: page, seed }) => {
  const host = seed.hosts[0]
  const title = `回归备忘 ${unique()}`
  const text = `回归正文 ${unique()}`
  const note = await api<Note>(page.request, '/notes', {
    serverId: host.id,
    title,
    content: text,
    pinned: false,
    category: '回归测试',
  })
  await button(page, `查看主机 ${host.name}`).click()
  await expect(button(page, '写备忘')).toHaveCount(1)
  await page.getByLabel('搜索备忘').fill('筛选不匹配的内容')
  for (let i = 0; i < 3; i++) await page.keyboard.press('Shift')
  const search = dialog(page, '随处搜索')
  await search.getByRole('combobox').fill(title)
  await expect(search.getByRole('option', { name: new RegExp(title) })).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(page.getByText(text, { exact: true })).toBeVisible()
  await button(page, '编辑').click()
  const editor = dialog(page, '编辑备忘')
  const newer = `新版本 ${unique()}`
  const response = await page.request.put(`/api/v1/notes/${encodeURIComponent(note.id)}`, {
    data: {
      serverId: host.id,
      title,
      content: newer,
      pinned: true,
      category: note.category,
      version: note.version,
    },
  })
  expect(response.ok()).toBeTruthy()
  await editor.getByLabel('正文').fill('保留这段草稿')
  await button(page, '保存备忘').click()
  await expect(editor.getByRole('alert')).toContainText('备忘已被修改')
  await expect(editor.getByLabel('正文')).toHaveValue('保留这段草稿')
  await button(page, '载入最新记录').click()
  await expect(page.getByText(newer, { exact: true })).toBeVisible()
  await button(page, '删除备忘').click()
  await button(page, '确认删除').click()
  await expect(page.getByText(title, { exact: true })).toHaveCount(0)
})

test('搜索请求失败后保留关键词并支持原地重试', async ({ signed: page, seed }) => {
  await page.route('**/api/v1/search?*', route => route.fulfill({ status: 503, json: { error: '测试服务暂不可用' } }), { times: 1 })
  await page.getByRole('searchbox', { name: '全局搜索' }).click()
  const palette = dialog(page, '随处搜索')
  const input = palette.getByRole('combobox')
  await input.fill(seed.hosts[0].ip)
  await expect(palette.getByText('正在搜索')).toBeVisible()
  await expect(palette.getByRole('alert')).toContainText('测试服务暂不可用')
  await expect(input).toHaveValue(seed.hosts[0].ip)
  await button(page, '重试').click()
  await expect(palette.getByRole('option')).toContainText(seed.hosts[0].name)
})
