import { useEffect, useState } from 'react'
import { message, send } from '../../api/client'
import { useAction, useMobile } from '../../api/hooks'
import { can, canAddServer } from '../../api/permissions'
import { Confirm, ErrorText, PageTitle } from '../../components/Common'
import { time } from '../../components/format'
import { Button, Field, Icon, Select, Submit, Toggle } from '../../components/md'
import { android, nativeWrite, offline, serverOrigin, type CacheStatus } from '../../platform/native'
import { clearCache, syncNotes } from '../../platform/snapshot'
import { configure, navigate, notify, useApp, useProfile, useRevision, useServers } from '../../stores/app'
import { openTab } from '../../stores/terminal'
import { DeviceSessions, TwoFactor } from './Security'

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

export function Settings({ addServer }: { addServer: () => void }) {
  const mobile = useMobile()
  const { user, settings } = useProfile()
  const servers = useServers().filter(
    (host) => can(user, 'bash:exec') && (host.mode === 'ssh' || host.username),
  )
  const [defaultServerId, choose] = useState(settings.defaultServerId || '')
  const [autoOpen, setAuto] = useState(settings.autoOpen)
  const [fontSize, resize] = useState(settings.fontSize || 14)
  const [modal, show] = useState<'device' | 'totp' | null>(null)
  const action = useAction()
  const validHost = servers.some((item) => item.id === defaultServerId)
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
  const primary = servers.find((host) => host.id === defaultServerId)
  if (!mobile)
    return (
      <section className="page desktop-settings">
        <PageTitle title="系统设置" subtitle="配置中心化管理面板的默认部署宿主机与 Bash 终端偏好">
          {canAddServer(user) && (
            <Button icon="add" onClick={addServer}>
              接入新主机
            </Button>
          )}
        </PageTitle>
        <form
          className="d-settings-grid"
          onSubmit={(event) => {
            event.preventDefault()
            void action.run(save)
          }}
        >
          <section className="surface-card">
            <div className="spread">
              <div>
                <h3>
                  <Icon name="dns" />
                  默认部署宿主机（默认终端目标）
                </h3>
                <p>
                  在 Bash 终端点击 <code>+</code> 或按 <code>Ctrl+Shift+T</code>{' '}
                  时，直接新开此机器的独立会话标签。
                </p>
              </div>
              {primary && <span className="status-pill ok">当前：{primary.name}</span>}
            </div>
            <div className="d-settings-host-list">
              {servers.map((host) => {
                const selected = host.id === defaultServerId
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
                      <div className="mono">
                        {host.username}@{host.ip}:{host.port} · {host.region}
                      </div>
                    </div>
                    <Icon name={selected ? 'radio_button_checked' : 'radio_button_unchecked'} />
                  </button>
                )
              })}
              {!servers.length && <p>暂无已配置 SSH 的主机</p>}
            </div>
          </section>
          <section className="surface-card">
            <h3>
              <Icon name="terminal" />
              Bash 终端行为
            </h3>
            <div className="d-settings-row">
              <div>
                <strong>进入 Bash 终端时自动打开默认宿主机</strong>
                <p>当没有任何活跃标签时，切换到 Bash 终端自动连接默认部署宿主机</p>
              </div>
              <md-switch
                aria-label="自动打开默认宿主机"
                selected={validHost && autoOpen}
                disabled={!validHost}
                onChange={() => setAuto(!autoOpen)}
              />
            </div>
            <div className="d-settings-row">
              <div>
                <strong>终端字体大小</strong>
                <p>当前 {fontSize}px（等宽字体）</p>
              </div>
              <div className="row">
                {[12, 13, 14, 15].map((n) => (
                  <button
                    key={n}
                    type="button"
                    className={`term-key-chip ${fontSize === n ? 'active' : ''}`}
                    onClick={() => resize(n)}
                  >
                    {n}px
                  </button>
                ))}
              </div>
            </div>
            <div className="d-settings-row">
              <div>
                <strong>快速体验多标签终端</strong>
                <p>在默认宿主机新开一个独立标签</p>
              </div>
              <Button icon="terminal" disabled={!primary} onClick={() => primary && openTab(primary)}>
                打开默认宿主机终端
              </Button>
            </div>
            <details>
              <summary>更多设置与账号安全</summary>
              <div className="stack">
                <label className="stack">
                  终端字号 · {fontSize} px
                  <input
                    type="range"
                    min={8}
                    max={36}
                    value={fontSize}
                    onChange={(e) => resize(Number(e.target.value))}
                  />
                </label>
                <Button onClick={() => show('totp')}>
                  {user.twoFactorEnabled ? '关闭两步验证' : '启用两步验证'}
                </Button>
                <Button variant="outline" onClick={() => show('device')}>
                  管理设备
                </Button>
              </div>
            </details>
            <ErrorText text={action.error} />
            <div className="actions">
              <Submit busy={action.busy}>保存设置</Submit>
            </div>
          </section>
        </form>
        {modal === 'device' && <DeviceSessions onClose={() => show(null)} />}
        {modal === 'totp' && <TwoFactor onClose={() => show(null)} />}
      </section>
    )
  return (
    <section className="page settings-form">
      <PageTitle title="系统设置" back={mobile ? () => navigate('more') : undefined} />
      <form
        className="card stack"
        onSubmit={(event) => {
          event.preventDefault()
          void action.run(save)
        }}
      >
        <div className="spread">
          <h3>Bash 终端</h3>
          {canAddServer(user) && (
            <Button variant="text" icon="add" onClick={addServer}>
              接入主机
            </Button>
          )}
        </div>
        <Select label="默认宿主机" value={validHost ? defaultServerId : ''} onValue={choose}>
          <option value="">每次手动选择</option>
          {servers.map((host) => (
            <option key={host.id} value={host.id}>
              {host.name} · {host.ip}
            </option>
          ))}
        </Select>
        <Toggle
          label="进入终端时自动打开默认宿主机"
          checked={validHost && autoOpen}
          disabled={!validHost}
          onChange={setAuto}
        />
        {!mobile && (
          <p className="muted">
            使用 <kbd>Ctrl + Shift + T</kbd> 新建默认宿主机连接。
          </p>
        )}
        <hr />
        <label className="stack">
          终端字号 · {fontSize} px
          <input
            type="range"
            min={8}
            max={36}
            step={1}
            value={fontSize}
            onChange={(event) => resize(Number(event.target.value))}
          />
        </label>
        <div className="font-preview" style={{ fontSize }}>
          $ uptime
        </div>
        <ErrorText text={action.error} />
        <div className="actions">
          <Submit busy={action.busy}>保存设置</Submit>
        </div>
      </form>
      <section className="card stack">
        <h3>账号安全</h3>
        <div className="spread">
          <div>
            <h4>两步验证</h4>
            <small className="subtle">
              {user.twoFactorEnabled ? '已启用验证器与备用码' : '登录时额外验证一次动态码'}
            </small>
          </div>
          <Button onClick={() => show('totp')}>
            {user.twoFactorEnabled ? '关闭两步验证' : '启用两步验证'}
          </Button>
        </div>
        <hr />
        <div className="spread">
          <h4>设备会话</h4>
          <Button variant="outline" onClick={() => show('device')}>
            管理设备
          </Button>
        </div>
      </section>
      {android && <AndroidSettings />}
      {modal === 'device' && <DeviceSessions onClose={() => show(null)} />}
      {modal === 'totp' && <TwoFactor onClose={() => show(null)} />}
    </section>
  )
}
