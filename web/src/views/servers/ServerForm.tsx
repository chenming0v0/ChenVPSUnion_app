import { useEffect, useState } from 'react'
import { send } from '../../api/client'
import { useAction } from '../../api/hooks'
import type { Server } from '../../api/types'
import { Chip, ErrorText, Panel, Secret } from '../../components/Common'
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
  const [mode, setMode] = useState<'ssh' | 'agent' | ''>('')
  const [withSsh, toggle] = useState(false)
  const [keyAuth, useKey] = useState(false)
  const [result, setResult] = useState<{ server: Server; installCommand?: string }>()
  const action = useAction()
  async function save(form: HTMLFormElement) {
    if (!mode) throw new Error('请先选择安装探针或纯 SSH')
    const entries = new FormData(form)
    const values: Record<string, string | number> = { mode }
    for (const [key, entry] of entries) {
      const value = key === 'password' || key === 'privateKey' ? String(entry) : String(entry).trim()
      if (value) values[key] = ['port', 'lat', 'lng'].includes(key) ? Number(value) : value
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
  return (
    <Panel
      title="接入主机"
      className="server-onboard"
      icon="dns"
      heading="接入新主机节点"
      subtitle="先填写连接信息并选择是否安装探针，地区、服务商与到期时间均为选填。"
      onClose={onClose}
      busy={action.busy}
    >
      <form
        autoComplete="off"
        className="panel-form"
        onSubmit={(event) => {
          event.preventDefault()
          const form = event.currentTarget
          void action.run(() => save(form))
        }}
      >
        <div className="panel-body stack">
          <section className="cf-section">
            <div className="cf-section-head">
              <Icon name="terminal" />
              1. 连接信息与认证（必填）
            </div>
            <Field
              name="name"
              label="主机名称"
              placeholder="例如：东京 IIJ 节点"
              data-focus=""
              required
              pattern=".*\S.*"
            />
            <Field name="ip" label="IP 或域名" required pattern="\S+" spellCheck={false} />
            {(mode === 'ssh' || withSsh) && (
              <div className="stack">
                <div className="fields">
                  <Field name="username" label="SSH 用户名" required pattern="\S+" autoComplete="off" />
                  <Field
                    name="port"
                    label="SSH 端口"
                    type="number"
                    min={1}
                    max={65535}
                    defaultValue={22}
                    required
                  />
                </div>
                <Field
                  name="fingerprint"
                  label="主机公钥 SHA256 指纹"
                  required
                  placeholder="SHA256:"
                  spellCheck={false}
                  hint="请通过可信渠道核对目标主机的公钥指纹"
                />
                <div className="pills">
                  <Chip active={!keyAuth} onClick={() => useKey(false)}>
                    密码
                  </Chip>
                  <Chip active={keyAuth} onClick={() => useKey(true)}>
                    私钥
                  </Chip>
                </div>
                {keyAuth ? (
                  <label className="field">
                    <span>SSH 私钥</span>
                    <textarea rows={6} name="privateKey" required spellCheck={false} autoCapitalize="none" />
                  </label>
                ) : (
                  <Password label="SSH 密码" name="password" required autoComplete="new-password" />
                )}
              </div>
            )}
          </section>
          <section className="cf-section">
            <h3 className="cf-section-head" aria-label="接入方式">
              <Icon name="sensors" />
              2. 明确选择接入方式
            </h3>
            <div className="cf-agent-grid">
              <button
                type="button"
                aria-label="纯 SSH"
                className={`cf-agent-card ${mode === 'ssh' ? 'active' : ''}`}
                aria-pressed={mode === 'ssh'}
                onClick={() => setMode('ssh')}
              >
                <span className="cf-agent-card-top">
                  <Icon name="terminal" />纯 SSH（不安装探针）
                </span>
                <span className="cf-agent-card-desc">使用 SSH 直连 Bash，主机以紧凑横条展示。</span>
              </button>
              <button
                type="button"
                aria-label="安装探针"
                className={`cf-agent-card ${mode === 'agent' ? 'active' : ''}`}
                aria-pressed={mode === 'agent'}
                onClick={() => setMode('agent')}
              >
                <span className="cf-agent-card-top">
                  <Icon name="monitoring" />
                  安装 Agent 探针
                </span>
                <span className="cf-agent-card-desc">
                  采集 CPU、内存、磁盘和 Docker 指标，保存后先显示「待检测」。
                </span>
              </button>
            </div>
            {mode === 'agent' && (
              <>
                <p className="cf-hint">
                  接入后在目标机执行安装命令。探针作为后台服务连接控制端，管理 Docker 需要访问 Docker 套接字。
                </p>
                <Toggle label="同时配置 SSH 终端" checked={withSsh} onChange={toggle} />
              </>
            )}
          </section>
          <details className="server-extra">
            <summary>地区、服务商与到期时间（选填）</summary>
            <div className="fields">
              <Field name="region" label="国家或地区" />
              <Field name="provider" label="服务商" />
              <Field name="lat" label="纬度" type="number" step="any" min={-90} max={90} />
              <Field name="lng" label="经度" type="number" step="any" min={-180} max={180} />
              <Field name="expireDate" label="到期日期" type="date" />
            </div>
          </details>
        </div>
        <footer className="stack">
          <ErrorText text={action.error} />
          <div className="actions">
            <Button variant="text" disabled={action.busy} onClick={onClose}>
              取消
            </Button>
            <Submit busy={action.busy} disabled={!mode}>
              {mode === 'agent' ? '生成安装命令' : '保存并接入'}
            </Submit>
          </div>
        </footer>
      </form>
    </Panel>
  )
}
