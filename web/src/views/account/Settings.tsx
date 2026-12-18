import { useEffect, useState } from 'react'
import { message, send } from '../../api/client'
import { useAction, useMobile } from '../../api/hooks'
import { can, canAddServer } from '../../api/permissions'
import { Confirm, ErrorText, PageTitle } from '../../components/Common'
import { time } from '../../components/format'
import { Button, Field, Select, Submit, Toggle } from '../../components/md'
import { android, nativeWrite, offline, serverOrigin, type CacheStatus } from '../../platform/native'
import { clearCache, syncNotes } from '../../platform/snapshot'
import { configure, navigate, notify, useApp, useProfile, useRevision, useServers } from '../../stores/app'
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
  const servers = useServers().filter((host) => can(user, 'bash:exec') && (host.mode === 'ssh' || host.username))
  const [defaultServerId, choose] = useState(settings.defaultServerId || '')
  const [autoOpen, setAuto] = useState(settings.autoOpen)
  const [fontSize, resize] = useState(settings.fontSize || 14)
  const [modal, show] = useState<'device' | 'totp' | null>(null)
  const action = useAction()
  const validHost = servers.some((item) => item.id === defaultServerId)
  async function save() {
    const value = { defaultServerId: validHost ? defaultServerId : '', autoOpen: validHost && autoOpen, fontSize }
    await send('/settings', value, 'PUT')
    useApp.setState((state) => (state.profile ? { profile: { ...state.profile, settings: value } } : {}))
    notify('系统设置已保存')
  }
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
          <Button onClick={() => show('totp')}>{user.twoFactorEnabled ? '关闭两步验证' : '启用两步验证'}</Button>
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
