import { useEffect, useId, useState } from 'react'
import { send } from '../../api/client'
import { useAction, useMobile } from '../../api/hooks'
import type { Server } from '../../api/types'
import { ServerExtras } from './ServerExtras'
import './server-form.css'
import './desktop-onboard.css'
import './mobile-onboard.css'
import { ErrorText, Panel, Secret } from '../../components/Common'
import { Button, Field, Icon, Password, Submit, Toggle } from '../../components/md'
import { loadServers, notify, useApp, useServers } from '../../stores/app'
import { Status } from './Telemetry'

export function Installation({
  host,
  command,
  onClose,
}: {
  host: Server
  command?: string
  onClose: () => void
}) {
  const current = useServers().find((item) => item.id === host.id) ?? host
  const [delayed, setDelayed] = useState(false)
  const action = useAction()
  useEffect(() => {
    if (current.status === 'online') return
    const timer = window.setTimeout(() => setDelayed(true), 30000)
    return () => window.clearTimeout(timer)
  }, [current.status])
  async function checkStatus() {
    await loadServers()
    const error = useApp.getState().serverError
    if (error) throw new Error(error)
    setDelayed(true)
  }
  const online = current.status === 'online'
  return (
    <Panel title="安装探针" onClose={onClose}>
      <div className="panel-body stack">
        <div className="spread" aria-live="polite">
          <h3>
            {host.name} · {host.ip}
          </h3>
          <Status server={current} />
        </div>
        {online ? (
          <p>已收到有效采样，探针接入成功。</p>
        ) : (
          <>
            <p>请在目标主机上使用管理员权限执行下列命令，等待探针上报有效采样。</p>
            {command ? (
              <Secret value={command} label="复制安装命令" />
            ) : (
              <ErrorText text="控制端未返回安装命令，请检查控制端部署设置。" />
            )}
            <div className="notice">
              <Icon name="lock" />
              安装命令包含接入凭据，请在关闭前复制并妥善保管。
            </div>
            {(delayed || current.status === 'offline') && (
              <p className="warning">
                尚未收到有效采样，请检查安装输出和网络连接。可在主机详情重新生成安装命令。
              </p>
            )}
            <ErrorText text={action.error} />
            <Button disabled={action.busy} onClick={() => void action.run(checkStatus)}>
              重新检测
            </Button>
          </>
        )}
      </div>
      <footer className="actions">
        <Button variant="primary" onClick={onClose}>
          完成
        </Button>
      </footer>
    </Panel>
  )
}

export function ServerForm({ onClose }: { onClose: () => void }) {
  const mobile = useMobile()
  const formId = useId()
  const [mode, setMode] = useState<'ssh' | 'agent'>('ssh')
  const [withSsh, toggle] = useState(false)
  const [keyAuth, setKeyAuth] = useState(true)
  const [showImpact, setImpact] = useState(false)
  const ssh = mode === 'ssh' || withSsh
  const [result, setResult] = useState<{ server: Server; installCommand?: string }>()
  const action = useAction()
  async function save(form: HTMLFormElement) {
    const entries = new FormData(form)
    const values: Record<string, string | number> = { mode }
    for (const [key, entry] of entries) {
      const value = key === 'password' || key === 'privateKey' ? String(entry) : String(entry).trim()
      if (value) values[key] = ['port', 'lat', 'lng', 'cpuCores'].includes(key) ? Number(value) : value
    }
    if ('lat' in values !== 'lng' in values) throw new Error('经度和纬度需同时填写')
    const created = await send<{ server: Server; installCommand?: string }>('/servers', values)
    void loadServers()

    if (mode === 'agent') setResult(created)
    else {
      notify('已接入 SSH 主机')
      onClose()
    }
  }
  if (result) return <Installation host={result.server} command={result.installCommand} onClose={onClose} />
  const authentication = (
    <>
      <div className="cf-auth-tabs">
        <button type="button" className={`cf-auth-tab ${keyAuth ? 'active' : ''}`} aria-pressed={keyAuth}
          data-action="cf-switch-auth" data-mode="key" aria-label={mobile ? undefined : 'SSH 密钥'} onClick={() => setKeyAuth(true)}>
          密钥认证
        </button>
        <button type="button" className={`cf-auth-tab ${!keyAuth ? 'active' : ''}`} aria-pressed={!keyAuth}
          data-action="cf-switch-auth" data-mode="password" onClick={() => setKeyAuth(false)}>
          <Icon name="password" />密码认证
        </button>
      </div>
      <label className="field" hidden={!keyAuth}>
        <span>私钥</span>
        <textarea name="privateKey" rows={2} required disabled={!keyAuth} spellCheck={false}
          autoCapitalize="none" placeholder="粘贴完整的 SSH 私钥，不支持本地文件路径" />
      </label>
      <div hidden={keyAuth}>
        <Password label="登录密码" name="password" required disabled={keyAuth}
          placeholder="输入远程登录密码" autoComplete="new-password" />
      </div>
    </>
  )
  const modeSelector = (
    <section className="cf-section cf-mode">
      <h3 className="cf-section-head" aria-label="接入方式">
        <Icon name="sensors" />
        2. 明确选择接入方式
      </h3>
      <div className="cf-agent-grid">
        <button
          type="button"
          data-action="cf-switch-agent" data-mode="ssh-only"
          aria-label="纯 SSH"
          className={`cf-agent-card ${mode === 'ssh' ? 'active' : ''}`}
          aria-pressed={mode === 'ssh'}
          onClick={() => setMode('ssh')}
        >
          <span className="cf-agent-card-top">
            <Icon name="terminal" />纯远程连接
          </span>
          <span className="cf-agent-card-desc">不修改目标主机、不装后台服务；列表以紧凑横条展示，点击直连 Bash</span>
        </button>
        <button
          type="button"
          data-action="cf-switch-agent" data-mode="agent"
          aria-label="安装探针"
          className={`cf-agent-card ${mode === 'agent' ? 'active' : ''}`}
          aria-pressed={mode === 'agent'}
          onClick={() => setMode('agent')}
        >
          <span className="cf-agent-card-top">
            <Icon name="monitoring" />
            安装监控探针
          </span>
          <span className="cf-agent-card-desc">
            部署轻量 systemd 探针采集 CPU / 内存 / 磁盘 / Docker；保存后先显示「待检测」
          </span>
        </button>
      </div>
      <p className="cf-hint">
        {mode === 'agent'
          ? '部署轻量探针采集状态与容器，保存后记为待检测'
          : '仅保存连接信息，不安装探针，点击即可直连终端'}
      </p>
      {mode === 'agent' && mobile && (
        <div className="m-agent-options">
          <Toggle label="同时配置 SSH 终端" checked={withSsh} onChange={toggle} />
          <button type="button" className="m-agent-help" aria-expanded={showImpact} onClick={() => setImpact(!showImpact)}>
            {withSsh ? '需核对 SSH 主机指纹' : '仅安装探针'} · 安装说明 <Icon name={showImpact ? 'expand_less' : 'expand_more'} />
          </button>
          {showImpact && <p>保存后在目标机执行安装命令。探针作为后台服务连接控制端，管理 Docker 需要访问 Docker 套接字。首次有效采样后才显示在线。</p>}
        </div>
      )}
      {mode === 'agent' && !mobile && (
        <div className="cf-impact-box">
          <p>保存后在目标机安装后台服务，管理容器需访问 Docker 套接字。</p>
          <Toggle label="同时配置 SSH 终端" checked={withSsh} onChange={toggle} />
        </div>
      )}
    </section>
  )
  return (
    <Panel
      title="接入主机"
      className="server-onboard"
      mobileBackIcon={mobile}
      icon={mobile ? undefined : 'dns'}
      headerAction={mobile && (
        <button className="m-onboard-confirm" type="submit" form={formId} disabled={action.busy} aria-label="确认接入">
          <Icon name="check" />
        </button>
      )}
      subtitle={mobile ? undefined : '先填写 SSH 连接信息并选择是否安装探针；硬件规格与地区均为选填，不写入虚构默认值'}
      onClose={onClose}
      busy={action.busy}
    >
      <form
        autoComplete="off"
        id={formId}
        className="panel-form"
        onSubmit={(event) => {
          event.preventDefault()
          const form = event.currentTarget
          void action.run(() => save(form))
        }}
      >
        <div className="panel-body stack">
          {modeSelector}
          <section className="cf-section cf-connection">
            <div className="cf-section-head">
              <Icon name="terminal" />
              {mode === 'agent' ? '1. 主机信息（SSH 认证选填）' : '1. 连接信息与认证（必填）'}
            </div>
            <Field
              name="name"
              label="主机备注"
              placeholder="如：东京节点"
              required
              pattern=".*\S.*"
            />
            <Field name="ip" label="地址或域名"
              placeholder="如：198.51.100.88" required pattern="\S+" spellCheck={false} />
            <fieldset className="ssh-fields" disabled={!ssh} aria-label="SSH 连接配置">
                <div className="cf-grid-2">
                  <Field
                    name="port"
                    label="端口"
                    type="number"
                    min={1}
                    max={65535}
                    defaultValue={22}
                    required
                  />
                  <Field name="username" label="用户名" required pattern="\S+" autoComplete="off" defaultValue="root" />
                </div>
            </fieldset>
          </section>
          <fieldset className="cf-section cf-credentials" disabled={!ssh} aria-label="SSH 认证">
            {authentication}
          </fieldset>
          <ServerExtras agent={mode === 'agent'} />
          <section className="cf-section" hidden={!ssh}>
            <div className="cf-section-head"><Icon name="verified_user" />SSH 主机身份核验（必填）</div>
            <Field
              name="fingerprint"
              label="主机公钥 SHA256 指纹"
              required
              disabled={!ssh}
              placeholder="SHA256:"
              spellCheck={false}
              hint="请通过可信渠道核对目标主机的公钥指纹"
            />
          </section>
          {mobile && <Button variant="text" disabled={action.busy} onClick={onClose}>取消</Button>}
        </div>
        <footer className="stack">
          <ErrorText text={action.error} />
          <div className="actions">
            {!mobile && <Button variant="text" disabled={action.busy} onClick={onClose}>取消</Button>}
            <Submit busy={action.busy}>
              保存主机
            </Submit>
          </div>
        </footer>
      </form>
    </Panel>
  )
}
