import { useEffect, useState } from 'react'
import { segment, send } from '../../api/client'
import { useAction, useRemote } from '../../api/hooks'
import type { SecurityOverview, Session, TrustedDeviceItem } from '../../api/types'
import { AsyncState, Confirm, ErrorText, Panel, Secret } from '../../components/Common'
import { time } from '../../components/format'
import { Button, Field, Icon, Password, Submit } from '../../components/md'
import { android, offline, type OfflineCodesResult } from '../../platform/native'
import { computeOfflineCodes, formatOfflineCode, rotateOfflineSeed, syncOfflineSeed } from '../../platform/offlineCode'
import { isPasskeySupported, registerPasskey } from '../../platform/passkey'
import { notify, useApp, useProfile, useRevision } from '../../stores/app'

export function DeviceSessions({ onClose }: { onClose: () => void }) {
  const sessions = useRemote<Session[]>('/sessions', useRevision())
  const [target, choose] = useState<Session | null>(null)
  async function revoke() {
    if (!target) return
    await send(`/sessions/${segment(target.id)}`, {}, 'DELETE')
    choose(null)
    sessions.reload()
    notify('已撤销设备会话')
  }
  return (
    <Panel title="设备会话" onClose={onClose}>
      <div className="panel-body stack">
        <AsyncState value={sessions} />
        {sessions.data?.map((session) => (
          <div key={session.id} className="card stack">
            <div className="inline">
              <Icon name="devices" />
              <div className="grow">
                <h3>{session.device}</h3>
                <p className="muted">{session.ip}</p>
              </div>
              {session.current && <span className="status-pill ok">当前设备</span>}
            </div>
            <div className="spread">
              <p className="muted">登录于 {time(session.createdAt)}</p>
              {!session.current && (
                <Button variant="outline" onClick={() => choose(session)}>
                  撤销会话
                </Button>
              )}
            </div>
          </div>
        ))}
      </div>
      {target && (
        <Confirm title="撤销设备会话" confirm="确认撤销" onClose={() => choose(null)} onConfirm={revoke}>
          <p>
            {target.device}（{target.ip}）将需要重新登录。
          </p>
        </Confirm>
      )}
    </Panel>
  )
}

export function TwoFactor({ onClose, onChanged }: { onClose: () => void; onChanged?: () => void }) {
  const { user } = useProfile()
  const overview = useRemote<SecurityOverview>('/auth/security', useRevision())
  const enabled = overview.data ? overview.data.totpEnabled : user.twoFactorEnabled
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [setup, setSetup] = useState<{ secret: string; uri: string }>()
  const [codes, setCodes] = useState<string[]>()
  const [qr, setQr] = useState('')
  const action = useAction()
  useEffect(() => {
    if (!setup) return
    let active = true
    import('qrcode')
      .then((mod) => mod.toDataURL(setup.uri, { width: 228, margin: 3 }))
      .then((url) => {
        if (active) setQr(url)
      })
      .catch(() => {
        if (active) setQr('')
      })
    return () => {
      active = false
    }
  }, [setup])
  async function submit() {
    if (!enabled && !setup) {
      setSetup(await send('/auth/totp/setup', { password }))
      setPassword('')
      return
    }
    if (enabled) {
      await send('/auth/totp/disable', { password, code: code.trim() })
      notify('已关闭身份验证器')
      onChanged?.()
      onClose()
      return
    }
    const result = await send<{ backupCodes: string[] }>('/auth/totp/enable', { code: code.trim() })
    setSetup(undefined)
    setCodes(result.backupCodes)
    setCode('')
    useApp.setState((state) =>
      state.profile
        ? { profile: { ...state.profile, user: { ...state.profile.user, twoFactorEnabled: true } } }
        : {},
    )
    onChanged?.()
  }
  return (
    <Panel
      title={codes ? '保存 8 位备用码' : enabled ? '关闭身份验证器' : '绑定身份验证器（TOTP）'}
      kind="dialog"
      onClose={onClose}
      busy={action.busy}
    >
      {codes ? (
        <>
          <div className="panel-body stack">
            <p>身份验证器已启用。以下 10 个 8 位一次性备用码仅展示一次，请妥善保存：</p>
            <div className="g2fa-backup-grid mono">
              {codes.map((c) => (
                <div key={c} className="g2fa-backup-cell">{c}</div>
              ))}
            </div>
            <Secret value={codes.join('\n')} label="复制全部备用码" />
          </div>
          <footer className="actions">
            <Button variant="primary" onClick={onClose}>
              已妥善保存
            </Button>
          </footer>
        </>
      ) : (
        <form
          className="panel-form"
          onSubmit={(event) => {
            event.preventDefault()
            void action.run(submit)
          }}
        >
          <div className="panel-body stack">
            {setup ? (
              <>
                <p>使用 Google Authenticator 等身份验证器扫描二维码，或手动输入密钥：</p>
                {qr && <img src={qr} width="200" height="200" className="qr" alt="两步验证二维码" />}
                <Secret value={setup.secret} label="复制密钥" />
              </>
            ) : (
              <Password
                required
                data-focus=""
                label="当前密码"
                value={password}
                onValue={setPassword}
                autoComplete="current-password"
              />
            )}
            {(setup || enabled) && (
              <Field
                label={enabled ? '动态验证码、离线安全码或备用码' : '动态验证码'}
                required
                autoFocus={!!setup}
                autoComplete="one-time-code"
                value={code}
                onValue={setCode}
              />
            )}
            <ErrorText text={action.error} />
          </div>
          <footer className="actions">
            <Button variant="text" disabled={action.busy} onClick={onClose}>
              取消
            </Button>
            <Submit busy={action.busy} danger={enabled}>
              {enabled ? '确认关闭' : setup ? '验证并启用' : '获取密钥'}
            </Submit>
          </footer>
        </form>
      )}
    </Panel>
  )
}

export function OfflineCodeDialog({
  email,
  allowRotate = false,
  onClose,
}: {
  email?: string
  allowRotate?: boolean
  onClose: () => void
}) {
  const [data, setData] = useState<OfflineCodesResult>()
  const [error, setError] = useState('')
  const action = useAction()

  async function refresh() {
    try {
      const res = await computeOfflineCodes(email)
      setData(res)
      setError('')
    } catch (err) {
      setError(err instanceof Error ? err.message : '无法读取离线安全码')
    }
  }

  useEffect(() => {
    void refresh()
    if (allowRotate && email && navigator.onLine) {
      void syncOfflineSeed(email).then(() => void refresh())
    }
    const timer = window.setInterval(() => void refresh(), 1000)
    return () => window.clearInterval(timer)
  }, [email, allowRotate])

  const remMin = data ? Math.floor(data.remainingSeconds / 60) : 0
  const remSec = data ? String(data.remainingSeconds % 60).padStart(2, '0') : '00'

  return (
    <Panel kind="dialog" title="离线 10 位安全码" onClose={onClose} busy={action.busy}>
      <div className="panel-body stack">
        <p className="muted">
          即使手机或平板<strong>完全离线断网</strong>，也可在此获取一次性 10 位验证码登录。每 15 分钟自动更新，每个码仅能使用一次。
        </p>
        {data?.available && data.code1 && data.code2 ? (
          <>
            <div className="g2fa-code-card mono">码 1 · {formatOfflineCode(data.code1)}</div>
            <div className="g2fa-code-card mono">码 2 · {formatOfflineCode(data.code2)}</div>
            <p className="muted" style={{ textAlign: 'center' }}>
              本组验证码剩余有效期 <strong className="mono">{remMin}:{remSec}</strong>
            </p>
          </>
        ) : (
          <p className="muted">
            本机尚未同步离线安全码种子。请先在联网状态下登录此账号一次，系统将自动加密缓存到本机。
          </p>
        )}
        <ErrorText text={error || action.error} />
      </div>
      <footer className="actions">
        {allowRotate && email && (
          <Button
            variant="outline"
            disabled={action.busy}
            onClick={() =>
              void action.run(async () => {
                await rotateOfflineSeed(email)
                await refresh()
                notify('已轮换离线安全码种子，旧验证码立即作废')
              })
            }
          >
            轮换种子
          </Button>
        )}
        <Button variant="primary" onClick={onClose}>
          完成
        </Button>
      </footer>
    </Panel>
  )
}

export function PasskeyManager({
  overview,
  onChanged,
  onClose,
}: {
  overview: SecurityOverview
  onChanged: () => void
  onClose: () => void
}) {
  const { user } = useProfile()
  const [name, setName] = useState('')
  const action = useAction()
  const supported = isPasskeySupported()

  async function add() {
    await registerPasskey(name, user.email, !overview.twoFactorEnabled)
    setName('')
    notify('通行密钥 / 生物识别绑定成功')
    onChanged()
  }

  async function remove(id: string) {
    await send(`/auth/passkey/${segment(id)}`, {}, 'DELETE')
    if (android) {
      await offline.deleteBiometricKey({ email: user.email }).catch(() => undefined)
    }
    notify('已移除通行密钥')
    onChanged()
  }

  async function toggleSkip() {
    await send('/auth/security', { skipPasswordEnabled: !overview.skipPasswordEnabled }, 'PATCH')
    notify(!overview.skipPasswordEnabled ? '已开启免密优先登录' : '已关闭跳过密码步骤')
    onChanged()
  }

  return (
    <Panel kind="dialog" title="通行密钥与生物识别" onClose={onClose} busy={action.busy}>
      <div className="panel-body stack">
        <p className="muted">
          绑定后可使用手机指纹、面容或 Windows Hello 一步免密登录，也可作为两步验证方式。
        </p>
        <div className="card spread">
          <div>
            <strong>尽可能跳过密码输入步骤</strong>
            <p className="muted">登录页优先使用通行密钥 / 生物指纹核验</p>
          </div>
          <md-switch
            aria-label="尽可能跳过密码输入步骤"
            selected={overview.skipPasswordEnabled}
            disabled={action.busy || (!overview.skipPasswordEnabled && overview.passkeys.length === 0)}
            onChange={() => void action.run(toggleSkip)}
          />
        </div>
        {overview.passkeys.map((pk) => (
          <div key={pk.id} className="card spread">
            <div className="inline grow">
              <Icon name={pk.kind === 'android_biometric' ? 'fingerprint' : 'passkey'} />
              <div className="grow">
                <strong>{pk.name}</strong>
                <p className="muted">
                  {pk.kind === 'android_biometric' ? 'Android 硬件指纹' : 'WebAuthn 通行密钥'} ·{' '}
                  {pk.lastUsedAt ? `最近使用 ${time(pk.lastUsedAt)}` : `创建于 ${time(pk.createdAt)}`}
                </p>
              </div>
            </div>
            <Button variant="outline" disabled={action.busy} onClick={() => void action.run(() => remove(pk.id))}>
              移除
            </Button>
          </div>
        ))}
        {!overview.passkeys.length && <p className="muted">尚未绑定任何通行密钥或指纹。</p>}
        {supported ? (
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              void action.run(add)
            }}
          >
            <Field
              label="设备备注名称（选填）"
              placeholder={android ? '如 Redmi K80 指纹' : '如 Windows Hello / 笔记本'}
              value={name}
              onValue={setName}
            />
            <Submit busy={action.busy}>
              {android ? '验证指纹并绑定本机密钥' : '新增通行密钥 / Windows Hello'}
            </Submit>
          </form>
        ) : (
          <p className="muted">当前环境不支持 WebAuthn，请在 Chrome/Edge/Safari 或 Android APP 中绑定。</p>
        )}
        <ErrorText text={action.error} />
      </div>
      <footer className="actions">
        <Button variant="text" onClick={onClose}>关闭</Button>
      </footer>
    </Panel>
  )
}

export function BackupCodesDialog({
  overview,
  onChanged,
  onClose,
}: {
  overview: SecurityOverview
  onChanged: () => void
  onClose: () => void
}) {
  const [password, setPassword] = useState('')
  const [codes, setCodes] = useState<string[]>()
  const action = useAction()

  async function regenerate() {
    const res = await send<{ backupCodes: string[] }>('/auth/backup-codes/regenerate', { password })
    setCodes(res.backupCodes)
    setPassword('')
    onChanged()
    notify('已重新生成 10 个 8 位备用码')
  }

  return (
    <Panel kind="dialog" title="8 位一次性备用码" onClose={onClose} busy={action.busy}>
      <div className="panel-body stack">
        {codes ? (
          <>
            <p>以下 10 个备用码仅展示一次，每个码仅可使用一次。旧备用码已立即作废：</p>
            <div className="g2fa-backup-grid mono">
              {codes.map((c) => (
                <div key={c} className="g2fa-backup-cell">{c}</div>
              ))}
            </div>
            <Secret value={codes.join('\n')} label="复制全部备用码" />
          </>
        ) : (
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              void action.run(regenerate)
            }}
          >
            <p className="muted">
              当前剩余可用备用码：<strong>{overview.backupCodeCount}</strong> 个。输入当前密码可重新生成 10 个全新 8 位备用码（旧码立即失效）。
            </p>
            <Password
              label="当前密码"
              autoComplete="current-password"
              required
              value={password}
              onValue={setPassword}
            />
            <ErrorText text={action.error} />
            <Submit busy={action.busy}>重新生成 10 个备用码</Submit>
          </form>
        )}
      </div>
      <footer className="actions">
        <Button variant="text" onClick={onClose}>关闭</Button>
      </footer>
    </Panel>
  )
}

export function Email2FADialog({
  overview,
  onChanged,
  onGoMailSettings,
  onClose,
}: {
  overview: SecurityOverview
  onChanged: () => void
  onGoMailSettings?: () => void
  onClose: () => void
}) {
  const action = useAction()
  async function toggle() {
    await send('/auth/security', { email2faEnabled: !overview.email2faEnabled }, 'PATCH')
    notify(!overview.email2faEnabled ? '已开启邮箱验证码' : '已关闭邮箱验证码')
    onChanged()
  }
  return (
    <Panel kind="dialog" title="邮箱验证码两步验证" onClose={onClose} busy={action.busy}>
      <div className="panel-body stack">
        <p className="muted">
          收件邮箱：<strong className="mono">{overview.emailHint}</strong>（优先使用辅助邮箱）。
        </p>
        {overview.smtpReady ? (
          <div className="card spread">
            <div>
              <strong>允许通过邮箱接收验证码</strong>
              <p className="muted">SMTP 发信服务已就绪，登录时可在「试试其他方式」中选择邮箱验证码</p>
            </div>
            <md-switch
              aria-label="允许通过邮箱接收验证码"
              selected={overview.email2faEnabled}
              disabled={action.busy}
              onChange={() => void action.run(toggle)}
            />
          </div>
        ) : (
          <div className="card stack">
            <strong>尚未配置 SMTP 邮件发信服务</strong>
            <p className="muted">
              {onGoMailSettings
                ? '请前往「系统设置 → 邮件服务」配置 SMTP 并发送测试邮件后再启用。'
                : '请使用电脑端网页版进入「系统设置 → 邮件服务」配置发信服务（手机端不提供此配置）。'}
            </p>
            {onGoMailSettings && (
              <Button
                variant="primary"
                icon="mail"
                onClick={() => {
                  onClose()
                  onGoMailSettings()
                }}
              >
                前往配置邮件服务
              </Button>
            )}
          </div>
        )}
        <ErrorText text={action.error} />
      </div>
      <footer className="actions">
        <Button variant="text" onClick={onClose}>关闭</Button>
      </footer>
    </Panel>
  )
}

export function TrustedDevicesDialog({
  devices,
  onChanged,
  onClose,
}: {
  devices: TrustedDeviceItem[]
  onChanged: () => void
  onClose: () => void
}) {
  const action = useAction()
  async function remove(id: string) {
    await send(`/auth/trusted-devices/${segment(id)}`, {}, 'DELETE')
    notify('已移除信任设备')
    onChanged()
  }
  async function clearAll() {
    await send('/auth/trusted-devices', {}, 'DELETE')
    notify('已清空所有信任设备')
    onChanged()
  }
  return (
    <Panel kind="dialog" title="30 天信任设备" onClose={onClose} busy={action.busy}>
      <div className="panel-body stack">
        <p className="muted">
          勾选「在此设备上不再询问」并通过两步验证的设备，30 天内免二次验证（高风险异常登录仍会被风控拦截）。
        </p>
        {devices.map((td) => (
          <div key={td.id} className="card spread">
            <div className="inline grow">
              <Icon name="devices" />
              <div className="grow">
                <strong>{td.device}</strong> {td.current && <span className="status-pill ok">当前设备</span>}
                <p className="muted mono">{td.ip} · 到期 {time(td.expiresAt)}</p>
              </div>
            </div>
            <Button variant="outline" disabled={action.busy} onClick={() => void action.run(() => remove(td.id))}>
              移除
            </Button>
          </div>
        ))}
        {!devices.length && <p className="muted">暂无已信任设备。</p>}
        <ErrorText text={action.error} />
      </div>
      <footer className="actions">
        {devices.length > 0 && (
          <Button variant="outline" disabled={action.busy} onClick={() => void action.run(clearAll)}>
            全部移除
          </Button>
        )}
        <Button variant="text" onClick={onClose}>关闭</Button>
      </footer>
    </Panel>
  )
}

export function TwoFactorHub({ onClose, onGoMailSettings }: { onClose: () => void; onGoMailSettings?: () => void }) {
  const { user } = useProfile()
  const [rev, setRev] = useState(0)
  const overview = useRemote<SecurityOverview>('/auth/security', rev)
  const [sub, setSub] = useState<'totp' | 'passkey' | 'offline' | 'backup' | 'email' | 'trusted' | null>(null)
  const action = useAction()
  const reload = () => {
    setRev((n) => n + 1)
    useApp.setState((s) => ({ revision: s.revision + 1 }))
  }

  async function toggleMaster() {
    if (!overview.data) return
    const next = !overview.data.twoFactorEnabled
    await send('/auth/security', { twoFactorEnabled: next }, 'PATCH')
    useApp.setState((s) =>
      s.profile ? { profile: { ...s.profile, user: { ...s.profile.user, twoFactorEnabled: next } } } : {},
    )
    notify(next ? '已开启两步验证' : '已关闭两步验证')
    reload()
  }

  return (
    <>
      <Panel kind="dialog" title="两步验证（2SV）" onClose={onClose} busy={action.busy}>
        <div className="panel-body stack">
          <AsyncState value={overview} />
          {overview.data && (
            <>
              <div className="card spread">
                <div>
                  <strong>{overview.data.twoFactorEnabled ? '两步验证已开启' : '两步验证未开启'}</strong>
                  <p className="muted">支持指纹通行密钥、数字匹配提示、离线安全码、TOTP、邮箱码与备用码</p>
                </div>
                <md-switch
                  aria-label="两步验证总开关"
                  selected={overview.data.twoFactorEnabled}
                  disabled={action.busy}
                  onChange={() => void action.run(toggleMaster)}
                />
              </div>
              <Button variant="outline" icon="fingerprint" onClick={() => setSub('passkey')}>
                通行密钥与生物识别（{overview.data.passkeys.length}）
              </Button>
              <Button variant="outline" icon="pin" onClick={() => setSub('offline')}>
                10 位离线安全码（断网可用）
              </Button>
              <Button variant="outline" icon="qr_code_2" onClick={() => setSub('totp')}>
                身份验证器（{overview.data.totpEnabled ? '已绑定' : '未绑定'}）
              </Button>
              <Button variant="outline" icon="mail" onClick={() => setSub('email')}>
                邮箱验证码（{overview.data.smtpReady ? (overview.data.email2faEnabled ? '已开启' : '未开启') : '未配置 SMTP'}）
              </Button>
              <Button variant="outline" icon="123" onClick={() => setSub('backup')}>
                8 位备用验证码（剩余 {overview.data.backupCodeCount}）
              </Button>
              <Button variant="outline" icon="devices" onClick={() => setSub('trusted')}>
                30 天信任设备（{overview.data.trustedDevices.length}）
              </Button>
            </>
          )}
          <ErrorText text={action.error} />
        </div>
        <footer className="actions">
          <Button variant="text" onClick={onClose}>关闭</Button>
        </footer>
      </Panel>
      {sub === 'totp' && <TwoFactor onClose={() => setSub(null)} onChanged={reload} />}
      {sub === 'passkey' && overview.data && <PasskeyManager overview={overview.data} onChanged={reload} onClose={() => setSub(null)} />}
      {sub === 'offline' && <OfflineCodeDialog email={user.email} allowRotate onClose={() => setSub(null)} />}
      {sub === 'backup' && overview.data && <BackupCodesDialog overview={overview.data} onChanged={reload} onClose={() => setSub(null)} />}
      {sub === 'email' && overview.data && <Email2FADialog overview={overview.data} onChanged={reload} onGoMailSettings={onGoMailSettings} onClose={() => setSub(null)} />}
      {sub === 'trusted' && overview.data && <TrustedDevicesDialog devices={overview.data.trustedDevices} onChanged={reload} onClose={() => setSub(null)} />}
    </>
  )
}
