import { useEffect, useState } from 'react'
import { segment, send } from '../../api/client'
import { useAction, useRemote } from '../../api/hooks'
import type { Session } from '../../api/types'
import { AsyncState, Confirm, ErrorText, Panel, Secret } from '../../components/Common'
import { time } from '../../components/format'
import { Button, Field, Icon, Password, Submit } from '../../components/md'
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

export function TwoFactor({ onClose }: { onClose: () => void }) {
  const [enabled] = useState(useProfile().user.twoFactorEnabled)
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
      notify('已关闭两步验证')
      onClose()
    } else {
      const result = await send<{ backupCodes: string[] }>('/auth/totp/enable', { code: code.trim() })
      setSetup(undefined)
      setCodes(result.backupCodes)
      setCode('')
    }
    useApp.setState((state) =>
      state.profile
        ? {
            profile: { ...state.profile, user: { ...state.profile.user, twoFactorEnabled: !enabled } },
          }
        : {},
    )
  }
  return (
    <Panel
      title={codes ? '保存备用码' : enabled ? '关闭两步验证' : '启用两步验证'}
      kind="dialog"
      onClose={onClose}
      busy={action.busy}
    >
      {codes ? (
        <>
          <div className="panel-body stack">
            <p>两步验证已启用。以下备用码仅展示一次，每个码可使用一次。</p>
            <Secret value={codes.join('\n')} label="复制备用码" />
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
                <p>使用身份验证器扫描二维码，或手动输入密钥。</p>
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
                label={enabled ? '动态验证码或备用码' : '动态验证码'}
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
