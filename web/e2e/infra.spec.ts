import { createHash, randomUUID } from 'node:crypto'
import { api, button, desktop, dialog, expect, mobile, shot, test } from './fixtures'
import { agent, inventory, metrics } from './probe'
import { countryName, groupRegions, mapPoints } from '../src/views/servers/regions'
import type { Server } from '../src/api/types'

test('模拟探针 · 在线口径、双端容器定位、嵌套弹窗与批量取消', async ({ signed: page, seed }) => {
  const hosts = seed.hosts.slice(0, 18)
  const peers = await Promise.all(hosts.map((host) => agent(page, host)))
  const active = peers.slice(0, 16)
  const commands: string[] = []
  const report = () => active.forEach((peer) => peer.send({ type: 'sample', metrics }))
  const timer = setInterval(report, 6000)
  try {
    for (const [i, peer] of peers.entries()) {
      const data = inventory(hosts[i].id)
      if (i) data.containers = []
      peer.socket.on('message', (raw) => {
        const { id, type } = JSON.parse(raw.toString())
        if (type === 'logs') {
          const line = JSON.stringify({ level: 'error', message: '测试日志' }) + '\n'
          peer.send({ type: 'data', id, data: Buffer.from(line).toString('base64') })
        }
        if (type === 'action') commands.push(id)
        if (type === 'inventory' || type === 'action') peer.send({ type: 'result', id, inventory: data })
      })
      peer.send({ type: 'index', inventory: data })
    }
    report()
    peers[16].send({ type: 'sample', metrics })
    peers[16].socket.close()
    const all = await api<Server[]>(page.request, '/servers')
    const monitored = all.filter((host) => host.mode === 'agent')
    const offline = page.getByTestId('host-card').filter({ hasText: hosts[16].name })
    await expect(offline).toContainText('离线')
    await expect(page.locator('.map-card')).toContainText(`探针在线 16/${monitored.length}`)
    await expect(page.locator('.map-card')).toContainText('纯 SSH 2')
    await expect(page.locator('.region-card').filter({ hasText: '测试区 1' })).toContainText('3/3')
    await page.locator('.region-card').filter({ hasText: '测试区 1' }).click()
    await expect(page.getByTestId('host-card')).toHaveCount(3)
    await expect(page.locator('.ssh-row')).toHaveCount(1)
    await page.locator('.region-card').filter({ hasText: '全部国家' }).click()
    await expect(page.getByTestId('host-card')).toHaveCount(18)
    await shot(page, 'desktop-live')
    for (const size of [mobile, desktop]) {
      await page.setViewportSize(size)
      const search = page.getByRole('searchbox', { name: '全局搜索' })
      const palette = dialog(page, '随处搜索')
      await search.click()
      const input = size === mobile ? search : palette.getByRole('combobox')
      await input.fill(`无匹配项 ${randomUUID()}`)
      const empty = size === mobile ? page.locator('.m-empty-title') : palette
      await expect(empty).toContainText('找到 0 台，共 20 台')
      await shot(page, size === mobile ? 'mobile-empty' : 'desktop-empty')
      await button(page, '清空搜索').click()
      if (size === desktop) {
        await expect(palette).toBeVisible()
        await expect(input).toHaveValue('')
        await expect(input).toBeFocused()
        await page.keyboard.press('Escape')
      }
      await expect(dialog(page, '随处搜索')).toHaveCount(0)
      await expect(page.getByTestId('host-card')).toHaveCount(18)
    }
    await page.setViewportSize(mobile)
    await expect(page.getByTestId('host-card').nth(3)).toBeInViewport({ ratio: 1 })
    await expect(page.getByTestId('host-card').first()).toContainText('CPU 0%')
    const cards = page.getByTestId('host-card')
    await expect(cards.nth(2).locator('.m-compact-net')).toBeInViewport({ ratio: 1 })
    const fab = button(page, '接入主机')
    await expect(fab).toBeVisible()
    await expect(page.locator('.m-fab-slot')).toHaveCSS('bottom', '94px')
    expect(await page.locator('.m-fab-slot').boundingBox()).toEqual({ x: 296, y: 658, width: 56, height: 56 })
    await expect(page.locator('.m-nav-bar')).toHaveCSS('height', '78px')
    expect((await cards.first().boundingBox())?.y).toBe(68)
    await shot(page, 'mobile-live')
    const list = page.locator('.m-scroller')
    await list.evaluate((node) => node.scrollTo(0, node.scrollHeight))
    await expect(cards.first()).not.toBeInViewport()
    expect(await page.locator('.m-fab-slot').boundingBox()).toEqual({ x: 296, y: 658, width: 56, height: 56 })
    await list.evaluate((node) => node.scrollTo(0, 0))
    await fab.click()
    await expect(dialog(page, '接入主机')).toBeVisible()
    await page.keyboard.press('Escape')
    await button(page, '主机筛选').click()
    await expect(dialog(page, '主机管理')).toContainText('在线 16/18')
    await button(page, '关闭菜单').click()
    await button(page, '主机筛选').click()
    const menu = dialog(page, '主机管理')
    await menu.getByRole('button', { name: /^离线/ }).click()
    await expect(cards).toHaveCount(1)
    await button(page, '主机筛选').click()
    await menu.getByRole('button', { name: /^全部/ }).click()
    await expect(cards).toHaveCount(18)
    await cards.first().getByRole('button', { name: '展开详细数据' }).click()
    const disk = cards.first().getByRole('group', { name: '硬盘用量' })
    const area = (await disk.boundingBox())!
    await page.mouse.move(area.x + 90, area.y + 10)
    await page.mouse.down()
    await page.mouse.move(area.x + 20, area.y + 10)
    await page.mouse.up()
    await expect(disk.locator('.bt-disk-slide[aria-hidden=false]')).toContainText('/data')
    await shot(page, 'mobile-disk')
    await button(page, `查看主机 ${hosts[16].name}`).click()
    await expect(page.locator('.server-details')).toContainText('离线')
    await expect(fab).toHaveCount(0)
    await expect(page.locator('.telemetry')).not.toContainText('0%')
    await expect(button(page, '写备忘')).toHaveCount(1)
    await expect(page.locator('.sample-time')).toContainText('采集于')
    await shot(page, 'mobile-offline')
    await button(page, '主机').click()
    for (const size of [mobile, desktop]) {
      await page.setViewportSize(size)
      const search = page.getByRole('searchbox', { name: '全局搜索' })
      const palette = dialog(page, '随处搜索')
      await search.click()
      const input = size === mobile ? search : palette.getByRole('combobox')
      await input.fill('nginx-proxy-manager')
      const match =
        size === mobile
          ? page.getByRole('button', { name: /nginx-proxy-manager/ })
          : palette.getByRole('option', { name: /nginx-proxy-manager/ })
      await expect(match).toContainText(hosts[0].name)
      await shot(page, size === mobile ? 'mobile-search' : 'desktop-search')
      await match.click()
      const detail = size === mobile ? page.getByRole('main') : dialog(page, 'nginx-proxy-manager')
      await expect(detail).toContainText('nginx-proxy-manager')
      await expect(detail).toContainText(hosts[0].name)
      await button(page, size === mobile ? '日志' : '实时日志').click()
      await expect(detail.locator('.log-stream .critical')).toContainText('测试日志')
      await button(page, size === mobile ? '环境' : '环境与挂载').click()
      await expect(detail).toContainText(size === mobile ? '读写' : 'rw · 读写')
      await expect(detail).toContainText(size === mobile ? '只读' : 'ro · 只读')
      await page.getByRole('button', { name: /^EXAMPLE_LABEL/ }).click()
      await expect(dialog(page, '环境变量')).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(detail).toBeVisible()
      await button(page, '返回').click()
      if (size === mobile) await button(page, '主机').click()
    }
    const box = page.getByRole('checkbox', { name: '选择 nginx-proxy-manager' })
    await button(page, '展开全部端口').first().click()
    await expect(dialog(page, '全部端口映射').locator('code')).toHaveCount(12)
    await page.keyboard.press('Escape')
    await box.check()
    await expect(button(page, '批量强制停止')).toHaveCount(0)
    await expect(button(page, '批量删除')).toHaveCount(0)
    await button(page, '批量重启').click()
    await expect(dialog(page, '确认重启 1 个容器')).toContainText(hosts[0].name)
    await page.keyboard.press('Escape')
    await button(page, '批量停止').click()
    await expect(dialog(page, '确认停止 1 个容器')).toContainText('nginx-proxy-manager')
    await shot(page, 'desktop-docker-confirm')
    await button(page, '取消').click()
    await page.getByRole('button', { name: /^已停止 1/ }).click()
    await expect(button(page, '批量重启')).toHaveCount(0)
    await expect(page.locator('.container-card')).toHaveCount(1)
    await expect(page.locator('.container-card')).toContainText('backup')
    await shot(page, 'desktop-docker-filter')
    await page.getByRole('button', { name: /^异常退出 1/ }).click()
    await expect(page.locator('.container-card')).toHaveCount(1)
    await expect(page.locator('.container-card')).toContainText('退出码 137')
    await page.getByRole('button', { name: /^全部 4/ }).click()
    await expect(box).not.toBeChecked()
    await expect(page.locator('.docker')).toContainText('退出码 137')
    expect(commands).toEqual([])
    await shot(page, 'desktop-docker')
    await button(page, '设置').click()
    await button(page, '配置加速源').first().click()
    const draft = page.getByLabel('镜像加速草稿', { exact: false })
    const mirrors = page.locator('dialog .secret pre').first()
    await expect(mirrors).toHaveText('https://mirror.example.org')
    await button(page, '从回读填入').click()
    await expect(draft).toHaveValue('https://mirror.example.org')
    await draft.fill('https://draft.example.org')
    await button(page, '保存草稿').click()
    await expect(page.getByText('镜像加速草稿已保存')).toBeVisible()
    await page.keyboard.press('Escape')
    await button(page, '容器').click()
    await button(page, '设置').click()
    await button(page, '配置加速源').first().click()
    await expect(draft).toHaveValue('https://draft.example.org')
    await expect(mirrors).toHaveText('https://mirror.example.org')
    await shot(page, 'desktop-mirrors')
    await page.keyboard.press('Escape')
    await button(page, '镜像').click()
    await expect(page.locator('.docker article')).toContainText('cache')
    await expect(button(page, '删除镜像')).toHaveCount(0)
    await button(page, '网络').click()
    await expect(page.locator('.docker article')).toContainText('系统资源')
    await expect(button(page, '删除网络')).toHaveCount(0)
    await button(page, '存储卷').click()
    await button(page, '删除存储卷').click()
    await expect(dialog(page, '删除存储卷')).toContainText('spare')
    await button(page, '取消').click()
    expect(commands).toEqual([])
    await button(page, '仓库').click()
    await button(page, '添加仓库').click()
    await page.getByLabel('仓库名称').fill('回归仓库')
    await page.getByLabel('仓库地址').fill('https://registry.example.invalid')
    await button(page, '保存仓库').click()
    await expect(page.locator('.docker article')).toContainText('registry.example.invalid')
    await button(page, '删除仓库').click()
    await button(page, '确认删除').click()
    await expect(page.getByText('暂无匹配的镜像仓库')).toBeVisible()
  } finally {
    clearInterval(timer)
    peers.forEach((peer) => peer.socket.close())
  }
})

test('接入主机 · SSH 表单唯一、探针待检测且选填项留空', async ({ signed: page }) => {
  const suffix = randomUUID().slice(0, 8)
  const sshName = `SSH 回归 ${suffix}`
  const sshIP = `ssh-${suffix}.e2e.example.invalid`
  await page.getByRole('main').getByRole('button', { name: '接入主机', exact: true }).click()
  let form = dialog(page, '接入主机')
  await expect(form.getByLabel('主机备注')).toHaveCount(1)
  await expect(form.getByLabel('地址或域名')).toHaveCount(1)
  await expect(form.getByRole('heading', { name: '接入方式' })).toHaveCount(1)
  await expect(button(page, '纯 SSH')).toHaveAttribute('aria-pressed', 'true')
  await expect(button(page, 'SSH 密钥')).toHaveAttribute('aria-pressed', 'true')
  await button(page, '密码认证').click()
  await button(page, '纯 SSH').click()
  await form.getByLabel('主机备注').fill(sshName)
  await form.getByLabel('地址或域名').fill(sshIP)
  await expect(form.getByLabel('主机备注')).toHaveCount(1)
  await expect(form.getByLabel('地址或域名')).toHaveCount(1)
  await form.getByLabel('用户名').fill('tester')
  await form.locator('summary').click()
  await form.getByLabel('服务商').fill('测试服务商')
  await form.getByLabel('到期日期').fill('2028-01-02')
  await form
    .getByLabel('主机公钥 SHA256 指纹')
    .fill(`SHA256:${createHash('sha256').update(sshIP).digest('base64').replace(/=+$/, '')}`)
  await form.getByLabel('登录密码').fill('test-only-password')
  await expect(form.getByLabel('用户名')).toHaveCount(1)
  await expect(form.getByLabel('登录密码')).toBeVisible()
  await button(page, '保存主机').click()
  await expect(form).toHaveCount(0)
  const sshHost = (await api<Server[]>(page.request, '/servers')).find((host) => host.name === sshName)
  expect(sshHost).toMatchObject({
    mode: 'ssh',
    status: 'ssh-only',
    ip: sshIP,
    provider: '测试服务商',
    expireDate: '2028-01-02',
  })

  const agentName = `探针回归 ${suffix}`
  const agentIP = `agent-${suffix}.e2e.example.invalid`
  await page.getByRole('main').getByRole('button', { name: '接入主机', exact: true }).click()
  form = dialog(page, '接入主机')
  await form.getByLabel('主机备注').fill(agentName)
  await form.getByLabel('地址或域名').fill(agentIP)
  await form.locator('summary').click()
  for (const label of ['所在地区', '服务商', '纬度', '经度', '到期日期']) {
    await expect(form.getByLabel(label)).toHaveValue('')
  }
  await shot(page, 'desktop-server-form')
  await button(page, '安装探针').click()
  const user = form.getByLabel('用户名')
  const withSsh = form.getByRole('switch', { name: '同时配置 SSH 终端' })
  await expect(user).toBeVisible()
  await expect(user).toBeDisabled()
  await withSsh.click()
  await expect(user).toBeEnabled()
  await user.fill('test-only')
  await expect(form.getByLabel('主机公钥 SHA256 指纹')).toBeVisible()
  await withSsh.click()
  await expect(user).toBeDisabled()
  await expect(user).toHaveValue('test-only')
  await form.getByLabel('地址或域名').fill('bad/address')
  await button(page, '保存主机').click()
  await expect(form.getByRole('alert')).toContainText('主机名或地址无效')
  await expect(form.getByLabel('主机备注')).toHaveValue(agentName)
  await form.getByLabel('地址或域名').fill(agentIP)
  await button(page, '保存主机').click()
  await expect(dialog(page, '安装探针')).toContainText('等待探针上报有效采样')
  const agentHost = (await api<Server[]>(page.request, '/servers')).find((host) => host.name === agentName)
  expect(agentHost).toMatchObject({
    mode: 'agent',
    status: 'pending',
    ip: agentIP,
    username: '',
    region: '',
    provider: '',
    expireDate: '',
  })
  expect(agentHost?.lat).toBeUndefined()
  expect(agentHost?.lng).toBeUndefined()
  const panel = dialog(page, '安装探针')
  await expect(panel).toContainText('待检测')
  await button(page, '重新检测').click()
  await expect(panel).toContainText('尚未收到有效采样')
  await expect(panel).toContainText(agentIP)
  await button(page, '完成').click()
  await button(page, `查看主机 ${agentName}`).click()
  await expect(page.locator('.server-details')).toContainText('待检测')
  await expect(button(page, '检测连接')).toBeVisible()
  await shot(page, 'desktop-pending')
  await page.setViewportSize(mobile)
  await expect(page.locator('.m-sd-probe-bar')).toContainText('节点尚未收到探针采样')
  await button(page, '检测连接').click()
  await expect(page.locator('.toast')).toContainText('尚未收到有效采样')
  await expect(page.locator('.server-details')).toContainText('待检测')
  await expect(button(page, '打开 Bash 终端')).toHaveCount(0)
})

test('地区聚合 · 同一国家的多条线路共用地图点，纯 SSH 单列', async ({ seed }) => {
  const [one, two, three] = seed.hosts
  const hosts: Server[] = [
    { ...one, region: '日本 · 东京', lat: 35.7, lng: 139.7, status: 'online' },
    { ...two, region: '日本 · 大阪', lat: 34.7, lng: 135.5, status: 'offline' },
    { ...three, region: '日本 · 测试', mode: 'ssh', status: 'ssh-only' },
  ]
  const groups = groupRegions(hosts)
  expect(groups).toHaveLength(1)
  expect(groups[0]).toMatchObject({ region: '日本', total: 2, online: 1, ssh: 1 })
  expect(mapPoints(groups)).toMatchObject([{ region: '日本', lat: 35.7, lng: 139.7, online: 1, total: 2 }])
  expect(countryName({ ...one, region: '自定义 · 测试' })).toBe('自定义 · 测试')
})

test('单容器 · 强制停止需确认，删除时停止失败不得继续', async ({ signed: page, seed }) => {
  const host = seed.hosts[0]
  const peer = await agent(page, host)
  const data = inventory(host.id)
  const commands: string[] = []
  let failStop = true
  peer.socket.on('message', raw => {
    const { id, type, action } = JSON.parse(raw.toString())
    if (type === 'action') {
      commands.push(action.action)
      if (action.action === 'stop' && failStop) {
        peer.send({ type: 'result', id, error: '停止失败' })
        return
      }
    }
    if (type === 'inventory' || type === 'action') peer.send({ type: 'result', id, inventory: data })
  })
  const report = () => peer.send({ type: 'sample', metrics })
  const timer = setInterval(report, 6000)
  try {
    report()
    peer.send({ type: 'index', inventory: data })
    await expect(button(page, `查看主机 ${host.name}`)).toContainText('在线')
    await button(page, 'Docker 批量').click()
    const menu = button(page, '管理 nginx-proxy-manager')
    async function prepare(label: string) {
      await menu.click()
      await button(page, label).click()
    }
    await prepare('强制停止')
    await expect(dialog(page, '确认强制停止 1 个容器')).toContainText('未保存的数据')
    await button(page, '取消').click()
    expect(commands).toEqual([])
    await prepare('删除容器')
    await expect(dialog(page, '确认删除 1 个容器')).toContainText('先停止')
    await button(page, '确认删除').click()
    await expect(dialog(page, '1 个操作失败')).toBeVisible()
    expect(commands).toEqual(['stop'])
    await page.keyboard.press('Escape')
    failStop = false
    await prepare('删除容器')
    await button(page, '确认删除').click()
    await expect(dialog(page, '确认删除 1 个容器')).toHaveCount(0)
    expect(commands).toEqual(['stop', 'stop', 'remove'])
  } finally {
    clearInterval(timer)
    peer.socket.close()
  }
})

test('主机详情 · 双端容器操作、状态回读与详情跳转', async ({ signed: page, seed }) => {
  const host = seed.hosts[1]
  const peer = await agent(page, host)
  const data = inventory(host.id)
  const commands: string[] = []
  peer.socket.on('message', raw => {
    const { id, type, action } = JSON.parse(raw.toString())
    if (type === 'action') {
      commands.push(`${action.action}:${action.id}`)
      if (action.action === 'start') data.containers[2].status = 'running'
    }
    if (type === 'inventory' || type === 'action') peer.send({ type: 'result', id, inventory: data })
  })
  const report = () => peer.send({ type: 'sample', metrics })
  const timer = setInterval(report, 6000)
  try {
    report()
    peer.send({ type: 'index', inventory: data })
    await page.setViewportSize({ width: 1420, height: 960 })
    const entry = button(page, `查看主机 ${host.name}`)
    await expect(entry).toContainText('在线')
    await entry.click()
    const desktopCard = page.locator('.sd-docker-card')
    await expect(desktopCard).toContainText('本机 Docker 容器 (4)')
    const backup = desktopCard.locator('.sd-container-row').filter({ hasText: 'backup' })
    await expect(backup.getByLabel('进入容器终端')).toHaveCount(0)
    await backup.getByRole('button', { name: '启动', exact: true }).click()
    await expect(dialog(page, '确认启动 1 个容器')).toContainText('backup')
    await button(page, '确认启动').click()
    await expect(backup.getByLabel('进入容器终端')).toBeVisible()
    await expect(backup.locator('.status-pill')).toHaveText('运行中')
    await desktopCard.scrollIntoViewIfNeeded()
    await shot(page, 'desktop-host-docker')
    await page.setViewportSize(mobile)
    const card = page.locator('.m-sd-docker-card')
    await expect(card).toContainText('本机 Docker (4)')
    await expect(card.getByLabel('进入容器终端')).toHaveCount(2)
    const proxy = card.locator('.m-sd-docker-row').filter({ hasText: 'nginx-proxy-manager' })
    await card.scrollIntoViewIfNeeded()
    await shot(page, 'mobile-host-docker')
    await proxy.getByText('重启').click()
    await expect(dialog(page, '确认重启 1 个容器')).toContainText(host.name)
    await button(page, '取消').click()
    expect(commands).toEqual(['start:test-2'])
    await proxy.getByText('重启').click()
    await button(page, '确认重启').click()
    await expect(dialog(page, '确认重启 1 个容器')).toHaveCount(0)
    expect(commands).toEqual(['start:test-2', 'restart:test-0'])
    await proxy.locator('.m-sd-docker-meta').click()
    await expect(button(page, '日志')).toBeVisible()
    await expect(page.getByRole('main')).toContainText('nginx-proxy-manager')
  } finally {
    clearInterval(timer)
    peer.socket.close()
  }
})
