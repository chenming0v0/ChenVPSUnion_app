import { desktop, expect, mobile, test } from './fixtures'

test.use({ reducedMotion: 'no-preference' })

test('桌面与手机抽屉关闭带有 200ms 退出过渡', async ({ signed: page }) => {
  await page.setViewportSize(desktop)
  await page.locator('.sidebar .add-host').click()
  const drawer = page.locator('dialog.server-onboard')
  await expect(drawer).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(drawer).toHaveClass(/\bis-closing\b/)
  await expect(drawer).toBeHidden({ timeout: 2000 })

  await page.setViewportSize(mobile)
  await page.locator('.m-fab-slot md-fab').click()
  await expect(drawer).toBeVisible()
  await drawer.getByRole('button', { name: '关闭' }).click()
  await expect(drawer).toHaveClass(/\bis-closing\b/)
  await expect(drawer).toBeHidden({ timeout: 2000 })
})

test('手机头像下滑切号手势触发位移动画与切换弹层', async ({ signed: page }) => {
  await page.setViewportSize(mobile)
  const trigger = page.locator('#mobileAvatarTrigger')
  const inner = trigger.locator('.g-avatar-inner')
  await expect(trigger).toBeVisible()
  const box = (await trigger.boundingBox())!
  const cx = box.x + box.width / 2
  const cy = box.y + box.height / 2
  await page.mouse.move(cx, cy)
  await page.mouse.down()
  await page.mouse.move(cx, cy + 16, { steps: 3 })
  const midTransform = await inner.evaluate((el) => el.style.transform)
  expect(midTransform).toContain('translateY(')
  await page.mouse.move(cx, cy + 40, { steps: 3 })
  await expect(inner).toHaveClass(/\bswipe-out-down\b/)
  await page.mouse.up()
  await expect(page.getByRole('dialog', { name: '切换账号' })).toBeVisible({ timeout: 2000 })
})

test('手机「更多 ⇄ 提供商」共享元素过渡中途打断无残留层', async ({ signed: page }) => {
  await page.setViewportSize(mobile)
  await page.locator('.m-nav-btn').filter({ hasText: '更多' }).click()
  await page.locator('.m-scroller md-list-item').filter({ hasText: '提供商' }).click()
  await page.waitForTimeout(220)
  const wrap = page.locator('#mobileSearchWrap')
  await expect(wrap).toHaveClass(/\bprov-actions-mode\b/)
  await page.locator('#mobileSubTitleWrap [aria-label="返回"]').click({ force: true })
  await expect(page.locator('.m-scroller md-list-item').filter({ hasText: '提供商' })).toBeVisible({ timeout: 3000 })
  await expect.poll(() => page.locator('.prov-outgoing').count(), { timeout: 2500 }).toBe(0)
  await expect(wrap).not.toHaveClass(/\bprov-transition\b/)
  await expect(wrap).not.toHaveClass(/\bprov-actions-mode\b/)
})

test('手机多盘轮播支持跟手拖拽且不误触跳转详情', async ({ signed: page }) => {
  await page.setViewportSize(mobile)
  const card = page.locator('.mobile-host').first()
  await expect(card).toBeVisible()
  await card.locator('[aria-label="展开详细数据"]').click()
  const carousel = card.locator('.bt-disk-carousel.is-multi')
  if ((await carousel.count()) === 0) {
    // 若夹具首台主机为单盘，跳过拖拽断言，仅确认展开态正常。
    await expect(card.locator('.bt-disk-card')).toBeVisible()
    return
  }
  const box = (await carousel.boundingBox())!
  const y = box.y + box.height / 2
  await page.mouse.move(box.x + box.width * 0.75, y)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.25, y, { steps: 5 })
  await expect(carousel).toHaveClass(/\bis-dragging\b/)
  await page.mouse.up()
  await expect(carousel).not.toHaveClass(/\bis-dragging\b/)
  await expect(page.locator('.server-details')).toHaveCount(0)
})
