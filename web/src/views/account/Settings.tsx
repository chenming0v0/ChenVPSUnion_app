import { DefaultHost } from './DefaultHost'
import { useEffect, useRef, useState } from 'react'
import { message, send } from '../../api/client'
import { useAction, useMobile, useRemote } from '../../api/hooks'
import { can, canAddServer } from '../../api/permissions'
import type { SecurityOverview } from '../../api/types'
import { Confirm, ErrorText } from '../../components/Common'
import { searchText, time } from '../../components/format'
import { Button, Field, Icon, Submit, Toggle } from '../../components/md'
import { android, nativeWrite, offline, serverOrigin, type CacheStatus } from '../../platform/native'
import { clearCache, syncNotes } from '../../platform/snapshot'
import { configure, navigate, notify, refreshAll, useApp, useProfile, useRevision, useServers } from '../../stores/app'
import { openTab } from '../../stores/terminal'
import { Providers } from '../models/Providers'
import { Routing } from '../models/Routing'
import { MailSettings } from './MailSettings'
import {
  BackupCodesDialog,
  DeviceSessions,
  Email2FADialog,
  OfflineCodeDialog,
  PasskeyManager,
  TrustedDevicesDialog,
  TwoFactor,
} from './Security'

function AndroidSettings() {
  const { user } = useProfile()
  const revision = useRevision()
  const [status, setStatus] = useState<CacheStatus>()
  const [url, setUrl] = useState('')
  const [confirm, show] = useState<'clear' | 'change' | null>(null)
  const action = useAction()
  useEffect(() => {
    let active = true
    offline
      .status()
      .then((info) => {
        if (active) {
          setStatus(info)
          setUrl((previous) => previous || info.serverUrl)
        }
      })
      .catch((error) => notify(message(error)))
    return () => {
      active = false
    }
  }, [revision])
  async function update(operation: () => Promise<void>) {
    await operation()
    setStatus(await offline.status())
    notify('离线设置已更新')
  }
  return (
    <section className="card stack">
      <h3>Android 控制端</h3>
      <Field label="HTTPS 地址" value={url} onValue={setUrl} type="url" />
      <div className="actions">
        <Button
          disabled={!status || url === status.serverUrl || action.busy}
          onClick={() =>
            void action.run(async () => {
              if (serverOrigin(url) !== status?.serverUrl) show('change')
              else setUrl(status.serverUrl)
            })
          }
        >
          更换控制端
        </Button>
      </div>
      {status && (
        <>
          <hr />
          <Toggle
            label="离线查看时验证指纹或锁屏"
            checked={status.locked !== false}
            disabled={action.busy}
            onChange={(locked) =>
              void action.run(() =>
                update(() => nativeWrite(() => offline.configure({ serverUrl: status.serverUrl, locked }))),
              )
            }
          />
          <dl className="info">
            <dt>离线备忘</dt>
            <dd>{status.count} 条</dd>
            <dt>上次更新</dt>
            <dd>{time(status.updatedAt)}</dd>
          </dl>
          <div className="row">
            <Button
              icon="refresh"
              disabled={action.busy || !can(user, 'notes:read')}
              onClick={() => void action.run(() => update(() => syncNotes(user)))}
            >
              刷新缓存
            </Button>
            <Button icon="delete" variant="outline" disabled={action.busy} onClick={() => show('clear')}>
              清空缓存
            </Button>
          </div>
        </>
      )}
      <ErrorText text={action.error} />
      {confirm && (
        <Confirm
          title={confirm === 'clear' ? '清空离线缓存' : '更换控制端'}
          confirm="确认"
          onClose={() => show(null)}
          onConfirm={async () => {
            if (confirm === 'change') await configure(url)
            else await update(clearCache)
            show(null)
          }}
        >
          <p>
            {confirm === 'change'
              ? '更换后将退出当前账号并清空设备上的离线缓存。'
              : '将清除设备上的离线备忘与主机目录，联网后可重新获取。'}
          </p>
        </Confirm>
      )}
    </section>
  )
}

type SettingsTabId = 'ai' | 'ai-routing' | 'hosts' | 'terminal' | 'display' | 'security' | 'mail' | 'sync'

const baseSettingsTabs: { id: SettingsTabId; icon: string; label: string }[] = [
  { id: 'hosts', icon: 'dns', label: '默认宿主机' },
  { id: 'terminal', icon: 'terminal', label: '终端偏好' },
  { id: 'ai', icon: 'hub', label: '模型供应商' },
  { id: 'ai-routing', icon: 'auto_awesome', label: '模型分工' },
  { id: 'display', icon: 'tune', label: '界面与显示' },
  { id: 'security', icon: 'shield', label: '安全与登录' },
  { id: 'sync', icon: 'cloud_sync', label: '同步与接入' },
]

function SettingsTabs({
  tabs,
  active,
  onSelect,
}: {
  tabs: { id: SettingsTabId; icon: string; label: string }[]
  active: SettingsTabId
  onSelect: (id: SettingsTabId) => void
}) {
  const track = useRef<HTMLDivElement>(null)
  const drag = useRef<{ startX: number; startScroll: number; moved: boolean } | null>(null)
  const [dragging, setDragging] = useState(false)
  const scrollBy = (dir: -1 | 1) => track.current?.scrollBy({ left: dir * 220, behavior: 'smooth' })
  return (
    <div className="m3-settings-tabs-bar">
      <button type="button" className="m3-settings-tabs-nav" aria-label="向左滚动标签" onClick={() => scrollBy(-1)}>
        <Icon name="chevron_left" />
      </button>
      <div
        ref={track}
        className={`m3-settings-tabs-track${dragging ? ' is-dragging' : ''}`}
        role="tablist"
        aria-label="系统设置分类"
        onWheel={(event) => {
          const el = track.current
          if (el && Math.abs(event.deltaY) > Math.abs(event.deltaX)) {
            el.scrollLeft += event.deltaY
            event.preventDefault()
          }
        }}
        onPointerDown={(event) => {
          if (event.button !== 0 || !track.current) return
          drag.current = { startX: event.clientX, startScroll: track.current.scrollLeft, moved: false }
        }}
        onPointerMove={(event) => {
          const state = drag.current
          const el = track.current
          if (!state || !el) return
          const dx = event.clientX - state.startX
          if (Math.abs(dx) > 5) {
            state.moved = true
            setDragging(true)
            el.scrollLeft = state.startScroll - dx
          }
        }}
        onPointerUp={() => {
          drag.current = null
          setDragging(false)
        }}
        onPointerCancel={() => {
          drag.current = null
          setDragging(false)
        }}
      >
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={active === item.id}
            className={`m3-settings-tab${active === item.id ? ' active' : ''}`}
            onClick={() => {
              if (!drag.current?.moved) onSelect(item.id)
            }}
          >
            <Icon name={item.icon} />
            <span>{item.label}</span>
          </button>
        ))}
      </div>
      <button type="button" className="m3-settings-tabs-nav" aria-label="向右滚动标签" onClick={() => scrollBy(1)}>
        <Icon name="chevron_right" />
      </button>
    </div>
  )
}

export function Settings({ addServer }: { addServer: () => void }) {
  const mobile = useMobile()
  const { user, settings } = useProfile()
  const allServers = useServers()
  const servers = can(user, 'bash:exec') ? allServers : []
  const canShowMailTab = !mobile && !android && can(user, 'team:admin')
  const visibleTabs = canShowMailTab
    ? [
        ...baseSettingsTabs.slice(0, 6),
        { id: 'mail' as const, icon: 'mail', label: '邮件服务' },
        ...baseSettingsTabs.slice(6),
      ]
    : baseSettingsTabs
  const initialTab = useApp.getState().target.settingsTab || 'hosts'
  const [tab, setTab] = useState<SettingsTabId>(initialTab === 'mail' && !canShowMailTab ? 'hosts' : initialTab)
  const [secRev, setSecRev] = useState(0)
  const security = useRemote<SecurityOverview>(tab === 'security' ? '/auth/security' : null, useRevision() + secRev)
  const reloadSecurity = () => setSecRev((n) => n + 1)
  useEffect(() => {
    if (tab === 'mail' && !canShowMailTab) setTab('hosts')
  }, [tab, canShowMailTab])
  const [hostQuery, setHostQuery] = useState('')
  const [defaultServerId, choose] = useState(settings.defaultServerId || '')
  const [autoOpen, setAuto] = useState(settings.autoOpen)
  const [fontSize, resize] = useState(settings.fontSize || 14)
  const [compactList, setCompactList] = useState(() => {
    try {
      return localStorage.getItem('cvu_mgmt_compact') === '1'
    } catch {
      return false
    }
  })
  const [compactHostCards, setCompactHostCards] = useState(() => {
    try {
      return localStorage.getItem('hostDensity') !== 'full'
    } catch {
      return true
    }
  })
  const [modal, show] = useState<'device' | 'totp' | 'passkey' | 'offline' | 'backup' | 'email' | 'trusted' | null>(null)
  const secAction = useAction()
  const action = useAction()
  const syncAction = useAction()
  const validHost = servers.some((item) => item.id === defaultServerId)
  const changed = defaultServerId !== (settings.defaultServerId || '') ||
    autoOpen !== settings.autoOpen || fontSize !== (settings.fontSize || 14)
  async function save() {
    const value = {
      defaultServerId: validHost ? defaultServerId : '',
      autoOpen: validHost && autoOpen,
      fontSize,
    }
    await send('/settings', value, 'PUT')
    useApp.setState((state) => (state.profile ? { profile: { ...state.profile, settings: value } } : {}))
    notify('系统设置已保存')
  }
  const primary = servers.find((host) => host.id === defaultServerId) ?? servers[0]
  const filteredServers = servers.filter((host) => searchText(hostQuery, host.name, host.ip, host.region, host.username, host.provider, host.tag || ''))

  function toggleCompactList() {
    const next = !compactList
    setCompactList(next)
    try {
      localStorage.setItem('cvu_mgmt_compact', next ? '1' : '0')
    } catch {
      /* session only */
    }
    notify(next ? '已开启紧凑数据列表' : '已切换为标准列表密度')
  }

  function toggleCompactHostCards() {
    const next = !compactHostCards
    setCompactHostCards(next)
    try {
      localStorage.setItem('hostDensity', next ? 'compact' : 'full')
    } catch {
      /* session only */
    }
    notify(next ? '手机主机页已切换为紧凑卡片' : '手机主机页已切换为详细卡片')
  }

  return (
    <section className={`page desktop-settings m3-settings-shell${mobile ? ' mobile-settings' : ''}`} aria-label="系统设置">
      {mobile && (
        <div className="m-sub-topbar">
          <md-icon-button type="button" aria-label="返回" onClick={() => navigate('more')}>
            <Icon name="arrow_back" />
          </md-icon-button>
          <span className="m-sub-title">系统设置</span>
          <span />
        </div>
      )}

      <SettingsTabs tabs={visibleTabs} active={tab} onSelect={setTab} />

      {tab === 'ai' || tab === 'ai-routing' || (tab === 'mail' && canShowMailTab) ? (
        <div className="d-settings-grid">
          {tab === 'ai' ? <Providers /> : tab === 'ai-routing' ? <Routing manage={() => setTab('ai')} /> : <MailSettings />}
        </div>
      ) : <form
        className="d-settings-grid"
        onSubmit={(event) => {
          event.preventDefault()
          void action.run(save)
        }}
      >
        {tab === 'hosts' && (
          <section className="m3-settings-card">
            {!mobile ? <>
              <DefaultHost primary={primary} hosts={filteredServers} count={servers.length}
                search={hostQuery} filter={setHostQuery} busy={action.busy}
                choose={id => choose(id === defaultServerId ? '' : id)} add={canAddServer(user) ? addServer : undefined} />
              {(changed || action.busy) && <div className="m3-settings-foot"><span className="m3-settings-field-help">更改尚未保存</span><Submit busy={action.busy}>保存设置</Submit></div>}
              <ErrorText text={action.error} />
            </> : <>
            <div className="m3-settings-section-head">
              <div>
                <h3 className="m3-settings-section-title">
                  <Icon name="dns" />
                  <span>默认部署宿主机（默认终端目标）</span>
                </h3>
                <p className="m3-settings-section-desc">
                  在 Bash 终端点击 <code>+</code> 或按 <code>Ctrl+Shift+T</code> 时，直接新开此机器的独立会话标签。
                </p>
              </div>
              <div className="m3-settings-head-tools">
                <div className="m3-settings-search">
                  <Icon name="search" />
                  <input
                    type="text"
                    aria-label="筛选默认宿主机"
                    value={hostQuery}
                    onChange={(event) => setHostQuery(event.target.value)}
                    placeholder="支持拼音/模糊筛选主机名、IP、地区..."
                    autoComplete="off"
                  />
                </div>
                {primary && <span className="status-pill ok">当前：{primary.name}</span>}
              </div>
            </div>

            <div className="d-settings-host-list">
              {filteredServers.map((host) => {
                const selected = host.id === primary?.id
                const address = `${host.username || 'root'}@${host.ip}:${host.port} · ${host.region}`
                return (
                  <button
                    key={host.id}
                    type="button"
                    aria-label={`设为默认 ${host.name}`}
                    aria-pressed={selected}
                    className={`d-settings-host-card ${selected ? 'selected' : ''}`}
                    onClick={() => choose(selected ? '' : host.id)}
                  >
                    <span className={`dot ${host.status}`} />
                    <div className="grow">
                      <div className="inline">
                        <span className="ellipsis">{host.name}</span>
                        {selected && <span className="d-term-default-badge">默认宿主机</span>}
                      </div>
                      <div className="mono">{address}</div>
                    </div>
                    <Icon name={selected ? 'radio_button_checked' : 'radio_button_unchecked'} />
                  </button>
                )
              })}
              {!filteredServers.length && (
                <p>{servers.length ? '没有匹配该关键字的主机' : '暂无已配置 SSH 的主机'}</p>
              )}
            </div>

            <ErrorText text={action.error} />
            <div className="m3-settings-foot">
              <span className="m3-settings-field-help">共 {servers.length} 台可用主机{changed ? ' · 更改尚未保存' : ' · 切换默认宿主机即时生效'}</span>
              <div className="m3-settings-foot-actions">
                {canAddServer(user) && (
                  <button type="button" className="m3-tool-btn outlined" onClick={addServer}>
                    <Icon name="add" /><span>接入主机</span>
                  </button>
                )}
                <button type="button" className="m3-tool-btn tonal" disabled={!primary} onClick={() => primary && openTab(primary)}>
                  <Icon name="terminal" /><span>打开默认宿主机终端</span>
                </button>
                <Submit busy={action.busy}>保存设置</Submit>
              </div>
            </div>
            </>}
          </section>
        )}

        {tab === 'terminal' && (
          <section className="m3-settings-card">
            <div className="m3-settings-section-head">
              <div>
                <h3 className="m3-settings-section-title">
                  <Icon name="terminal" />
                  <span>Bash 终端行为与外观</span>
                </h3>
                <p className="m3-settings-section-desc">控制切换至终端时的自动连接策略、字体大小与快捷键体验。</p>
              </div>
              {primary && <span className="status-pill primary">目标：{primary.name}</span>}
            </div>

            <div className="m3-settings-toggle-grid cols-2">
              <div className="m3-settings-toggle-card">
                <div>
                  <div className="m3-settings-field-label">进入 Bash 终端时自动打开默认宿主机</div>
                  <div className="m3-settings-field-help">当没有任何活跃标签时，切换到 Bash 终端自动连接默认部署宿主机</div>
                </div>
                <md-switch
                  aria-label="自动打开默认宿主机"
                  selected={validHost && autoOpen}
                  disabled={!validHost}
                  onChange={() => setAuto(!autoOpen)}
                />
              </div>

              <div className="m3-settings-toggle-card">
                <div>
                  <div className="m3-settings-field-label">快速体验多标签终端</div>
                  <div className="m3-settings-field-help">使用 <code>Ctrl+Shift+T</code> 或点击右侧按钮在默认宿主机新开独立标签</div>
                </div>
                <Button icon="terminal" disabled={!primary} onClick={() => primary && openTab(primary)}>
                  打开终端
                </Button>
              </div>
            </div>

            <div className="m3-settings-toggle-card is-stack">
              <div className="m3-settings-section-head">
                <div>
                  <div className="m3-settings-field-label">终端字体大小</div>
                  <div className="m3-settings-field-help">当前 {fontSize}px（等宽字体，支持 8px – 36px 调节）</div>
                </div>
                <div className="row">
                  {[12, 13, 14, 15, 16].map((n) => (
                    <button
                      key={n}
                      type="button"
                      className={`term-key-tag ${fontSize === n ? 'active' : ''}`}
                      onClick={() => resize(n)}
                    >
                      {n}px
                    </button>
                  ))}
                </div>
              </div>
              <div className="m3-settings-slider-row">
                <span className="mono">8px</span>
                <input
                  type="range"
                  className="m3-settings-slider"
                  aria-label="终端字号滑块"
                  min={8}
                  max={36}
                  step={1}
                  value={fontSize}
                  onChange={(event) => resize(Number(event.target.value))}
                />
                <span className="mono">36px</span>
              </div>
              <div className="m3-settings-font-preview" style={{ fontSize }}>
                {primary ? `${primary.username}@${primary.ip}:~# uptime && free -h` : '$ uptime && free -h'}
              </div>
            </div>

            <ErrorText text={action.error} />
            <div className="m3-settings-foot">
              <span className="m3-settings-field-help">修改后点击保存即可同步到当前账号</span>
              <div className="m3-settings-foot-actions">
                <Submit busy={action.busy}>保存设置</Submit>
              </div>
            </div>
          </section>
        )}

        {tab === 'display' && (
          <section className="m3-settings-card">
            <div className="m3-settings-section-head">
              <div>
                <h3 className="m3-settings-section-title">
                  <Icon name="tune" />
                  <span>界面布局与列表密度</span>
                </h3>
                <p className="m3-settings-section-desc">按设备习惯调整数据表与手机主机卡片的默认展示密度（保存在本机）。</p>
              </div>
            </div>

            <div className="m3-settings-toggle-grid cols-2">
              <div className="m3-settings-toggle-card">
                <div>
                  <div className="m3-settings-field-label">紧凑数据列表</div>
                  <div className="m3-settings-field-help">在成员、令牌与操作日志表格中启用高密度行距</div>
                </div>
                <md-switch
                  aria-label="紧凑数据列表"
                  selected={compactList}
                  onChange={toggleCompactList}
                />
              </div>

              <div className="m3-settings-toggle-card">
                <div>
                  <div className="m3-settings-field-label">手机端主机紧凑卡片</div>
                  <div className="m3-settings-field-help">手机主机页默认使用紧凑指标卡片，单屏展示更多节点</div>
                </div>
                <md-switch
                  aria-label="手机端主机紧凑卡片"
                  selected={compactHostCards}
                  onChange={toggleCompactHostCards}
                />
              </div>
            </div>
          </section>
        )}

        {tab === 'security' && (
          <section className="m3-settings-card">
            <div className="m3-settings-section-head">
              <div className="m3-settings-section-heading">
                <h2 className="m3-settings-section-title">两步验证与安全中心</h2>
                <div className="m3-settings-section-desc">
                  当前登录账号：{user.name}（{user.role} · {user.email}）· 30 天信任设备免重登，异常登录自动拦截
                </div>
              </div>
              <div className="ai-gw-head-acts">
                <span className={`status-pill ${user.twoFactorEnabled ? 'ok' : 'neutral'}`}>
                  {user.twoFactorEnabled ? '两步验证已开启' : '未开启两步验证'}
                </span>
                {security.data && (
                  <button
                    type="button"
                    className={`m3-tool-btn ${security.data.twoFactorEnabled ? 'outlined' : 'primary'}`}
                    disabled={secAction.busy}
                    onClick={() =>
                      void secAction.run(async () => {
                        const next = !security.data!.twoFactorEnabled
                        await send('/auth/security', { twoFactorEnabled: next }, 'PATCH')
                        useApp.setState((s) =>
                          s.profile
                            ? { profile: { ...s.profile, user: { ...s.profile.user, twoFactorEnabled: next } } }
                            : {},
                        )
                        reloadSecurity()
                        notify(next ? '已开启两步验证' : '已关闭两步验证')
                      })
                    }
                  >
                    <Icon name={security.data.twoFactorEnabled ? 'shield' : 'verified_user'} />
                    <span>{security.data.twoFactorEnabled ? '关闭两步验证' : '开启两步验证'}</span>
                  </button>
                )}
              </div>
            </div>

            <div className="m3-settings-toggle-grid cols-2">
              <div className="m3-settings-toggle-card is-stack">
                <div className="d-sec-card-top">
                  <span className="d-sec-ico"><Icon name="fingerprint" /></span>
                  <div className="grow">
                    <div className="m3-settings-field-label">通行密钥与生物识别</div>
                    <div className="m3-settings-field-help">
                      已绑定 {security.data?.passkeys.length ?? 0} 个（支持指纹 / Windows Hello 一步免密登录）
                    </div>
                  </div>
                  <button type="button" className="m3-tool-btn sm outlined" disabled={!security.data} onClick={() => show('passkey')}>管理</button>
                </div>
                {security.data && (
                  <div className="d-sec-inline-switch">
                    <span className="m3-settings-field-help">尽可能跳过密码输入步骤</span>
                    <md-switch
                      aria-label="尽可能跳过密码输入步骤"
                      selected={security.data.skipPasswordEnabled}
                      disabled={secAction.busy || (!security.data.skipPasswordEnabled && !security.data.passkeys.length)}
                      onChange={() =>
                        void secAction.run(async () => {
                          await send('/auth/security', { skipPasswordEnabled: !security.data!.skipPasswordEnabled }, 'PATCH')
                          reloadSecurity()
                        })
                      }
                    />
                  </div>
                )}
              </div>

              <div className="m3-settings-toggle-card is-stack">
                <div className="d-sec-card-top">
                  <span className="d-sec-ico green"><Icon name="smartphone" /></span>
                  <div className="grow">
                    <div className="m3-settings-field-label">客户端登录提示（数字匹配）</div>
                    <div className="m3-settings-field-help">
                      向 {security.data?.promptDeviceCount ?? 0} 部已登录设备发送数字匹配提示
                    </div>
                  </div>
                  {security.data && (
                    <md-switch
                      aria-label="客户端登录提示"
                      selected={security.data.prompt2faEnabled}
                      disabled={secAction.busy}
                      onChange={() =>
                        void secAction.run(async () => {
                          await send('/auth/security', { prompt2faEnabled: !security.data!.prompt2faEnabled }, 'PATCH')
                          reloadSecurity()
                        })
                      }
                    />
                  )}
                </div>
                <div className="d-sec-inline-switch">
                  <span className="m3-settings-field-help">查看并管理所有已登录设备会话</span>
                  <button type="button" className="m3-tool-btn sm outlined" onClick={() => show('device')}>管理设备</button>
                </div>
              </div>

              <div className="m3-settings-toggle-card">
                <span className="d-sec-ico purple"><Icon name="pin" /></span>
                <div className="grow">
                  <div className="m3-settings-field-label">安全码（离线 10 位验证码）</div>
                  <div className="m3-settings-field-help">每 15 分钟滚动生成 2 组验证码，断网离线可用</div>
                </div>
                <button type="button" className="m3-tool-btn sm outlined" onClick={() => show('offline')}>查看安全码</button>
              </div>

              <div className="m3-settings-toggle-card">
                <span className="d-sec-ico amber"><Icon name="qr_code_2" /></span>
                <div className="grow">
                  <div className="m3-settings-field-label">身份验证器（TOTP）</div>
                  <div className="m3-settings-field-help">
                    {security.data?.totpEnabled ? '已绑定 TOTP 验证器应用' : '尚未绑定 Google Authenticator 等应用'}
                  </div>
                </div>
                <button type="button" className="m3-tool-btn sm outlined" onClick={() => show('totp')}>
                  {security.data?.totpEnabled ? '管理 / 关闭' : '绑定验证器'}
                </button>
              </div>

              <div className="m3-settings-toggle-card is-stack">
                <div className="d-sec-card-top">
                  <span className="d-sec-ico"><Icon name="mail" /></span>
                  <div className="grow">
                    <div className="m3-settings-field-label">邮箱验证码</div>
                    <div className="m3-settings-field-help">
                      {security.data?.smtpReady
                        ? `发往 ${security.data.emailHint}`
                        : canShowMailTab
                          ? '尚未启用 SMTP 邮件发信服务'
                          : '请在电脑端网页配置邮件发信服务'}
                    </div>
                  </div>
                  <button type="button" className="m3-tool-btn sm outlined" disabled={!security.data} onClick={() => show('email')}>设置</button>
                </div>
                {canShowMailTab && (
                  <div className="d-sec-inline-switch">
                    <span className="m3-settings-field-help">SMTP 发信服务配置</span>
                    <button type="button" className="m3-tool-btn sm tonal" onClick={() => setTab('mail')}>配置邮件服务</button>
                  </div>
                )}
              </div>

              <div className="m3-settings-toggle-card">
                <span className="d-sec-ico green"><Icon name="123" /></span>
                <div className="grow">
                  <div className="m3-settings-field-label">备用验证码（8 位）</div>
                  <div className="m3-settings-field-help">
                    剩余 {security.data?.backupCodeCount ?? 0} 个可用的一次性应急验证码
                  </div>
                </div>
                <button type="button" className="m3-tool-btn sm outlined" disabled={!security.data} onClick={() => show('backup')}>管理备用码</button>
              </div>
            </div>

            <div className="m3-settings-toggle-card">
              <div>
                <div className="m3-settings-field-label">30 天信任设备（免二次验证）</div>
                <div className="m3-settings-field-help">
                  当前共 {security.data?.trustedDevices.length ?? 0} 台已信任设备；高风险异常登录仍会被风控拦截
                </div>
              </div>
              <button type="button" className="m3-tool-btn sm outlined" disabled={!security.data} onClick={() => show('trusted')}>管理信任设备</button>
            </div>
            <ErrorText text={secAction.error || security.error} />
          </section>
        )}

        {tab === 'sync' && (
          <>
            <section className="m3-settings-card">
              <div className="m3-settings-section-head">
                <div>
                  <h3 className="m3-settings-section-title">
                    <Icon name="hub" />
                    <span>节点接入与云端同步</span>
                  </h3>
                  <p className="m3-settings-section-desc">
                    当前账号可见 {allServers.length} 台主机，可手动刷新云端状态或接入新节点。
                  </p>
                </div>
              </div>

              <div className="m3-settings-toggle-grid cols-2">
                <div className="m3-settings-toggle-card">
                  <div>
                    <div className="m3-settings-field-label">手动同步云端状态</div>
                    <div className="m3-settings-field-help">立即重新拉取主机列表、权限与监控快照</div>
                  </div>
                  <Button
                    icon="sync"
                    disabled={syncAction.busy}
                    onClick={() => void syncAction.run(async () => { await refreshAll(); notify('已同步最新云端状态') })}
                  >
                    {syncAction.busy ? '同步中…' : '立即同步'}
                  </Button>
                </div>

                {canAddServer(user) && (
                  <div className="m3-settings-toggle-card">
                    <div>
                      <div className="m3-settings-field-label">接入新主机节点</div>
                      <div className="m3-settings-field-help">配置 SSH 或安装 Agent 探针以纳管新服务器</div>
                    </div>
                    <Button variant="primary" icon="add" onClick={addServer}>
                      接入新主机
                    </Button>
                  </div>
                )}
              </div>
              <ErrorText text={syncAction.error} />
            </section>
            {android && <AndroidSettings />}
          </>
        )}
      </form>}

      {modal === 'device' && <DeviceSessions onClose={() => show(null)} />}
      {modal === 'totp' && <TwoFactor onClose={() => show(null)} onChanged={reloadSecurity} />}
      {modal === 'passkey' && security.data && (
        <PasskeyManager overview={security.data} onChanged={reloadSecurity} onClose={() => show(null)} />
      )}
      {modal === 'offline' && <OfflineCodeDialog email={user.email} allowRotate onClose={() => show(null)} />}
      {modal === 'backup' && security.data && (
        <BackupCodesDialog overview={security.data} onChanged={reloadSecurity} onClose={() => show(null)} />
      )}
      {modal === 'email' && security.data && (
        <Email2FADialog
          overview={security.data}
          onChanged={reloadSecurity}
          onGoMailSettings={canShowMailTab ? () => setTab('mail') : undefined}
          onClose={() => show(null)}
        />
      )}
      {modal === 'trusted' && security.data && (
        <TrustedDevicesDialog devices={security.data.trustedDevices} onChanged={reloadSecurity} onClose={() => show(null)} />
      )}
    </section>
  )
}
