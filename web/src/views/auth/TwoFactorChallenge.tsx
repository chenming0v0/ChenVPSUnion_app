import { useEffect, useState } from 'react'
import { message, request, sessionGeneration } from '../../api/client'
import { useAction } from '../../api/hooks'
import type { LoginChallenge, LoginResult, TwoFactorMethod } from '../../api/types'
import { ErrorText } from '../../components/Common'
import { Icon } from '../../components/md'
import { android } from '../../platform/native'
import { authenticatePasskey } from '../../platform/passkey'
import { completeLogin } from '../../stores/app'

const METHOD_META: Record<TwoFactorMethod, { icon: string; title: string; desc: (hint: string) => string }> = {
  prompt: {
    icon: 'smartphone',
    title: '客户端登录提示',
    desc: () => '在已登录的手机上点按「是」并匹配数字',
  },
  passkey: {
    icon: 'fingerprint',
    title: '使用通行密钥 / 生物指纹',
    desc: () => '通过手机指纹、面容或 Windows Hello 确认',
  },
  offline_code: {
    icon: 'pin',
    title: '使用 10 位离线安全码',
    desc: () => '打开手机或平板「安全性与登录 → 安全码」，离线可用',
  },
  totp: {
    icon: 'qr_code_2',
    title: '使用身份验证器验证码',
    desc: () => '输入 Google Authenticator 等生成的 6 位动态码',
  },
  email: {
    icon: 'mail',
    title: '发送验证码至邮箱',
    desc: (hint) => `发送至 ${hint}`,
  },
  backup: {
    icon: '123',
    title: '使用 8 位一次性备用码',
    desc: () => '应急登录使用，每个备用码仅可消耗一次',
  },
}

export function TwoFactorChallenge({
  email,
  challenge,
  onBack,
}: {
  email: string
  challenge: LoginChallenge
  onBack: () => void
}) {
  const [method, setMethod] = useState<TwoFactorMethod | 'choose'>(challenge.defaultMethod || challenge.methods[0] || 'totp')
  const [code, setCode] = useState('')
  const [trustDevice, setTrustDevice] = useState(true)
  const [emailSent, setEmailSent] = useState(false)
  const [emailHint, setEmailHint] = useState(challenge.emailHint)
  const [cooldown, setCooldown] = useState(0)
  const [pollError, setPollError] = useState('')
  const action = useAction()

  useEffect(() => {
    if (cooldown <= 0) return
    const timer = window.setTimeout(() => setCooldown((v) => Math.max(0, v - 1)), 1000)
    return () => window.clearTimeout(timer)
  }, [cooldown])

  useEffect(() => {
    if (method !== 'prompt') return
    const controller = new AbortController()
    let timer: number | undefined
    const poll = async () => {
      if (controller.signal.aborted) return
      try {
        const expected = sessionGeneration()
        const res = await request<{ status: 'pending' | 'approved' | 'rejected' | 'expired'; session?: LoginResult }>(
          '/auth/2fa/prompt/poll',
          {
            method: 'POST',
            body: {
              challengeToken: challenge.challengeToken,
              trustDevice,
              ...(android ? { client: 'android' } : {}),
            },
            anonymous: true,
            signal: controller.signal,
          },
        )
        if (controller.signal.aborted) return
        if (res.status === 'approved' && res.session) {
          await completeLogin(res.session, expected)
          return
        }
        if (res.status === 'rejected') {
          setPollError('另一台设备已拒绝此次登录请求，请选择其他验证方式或返回重试。')
          return
        }
        if (res.status === 'expired') {
          setPollError('登录验证请求已过期，请返回重新登录。')
          return
        }
      } catch (err) {
        if (!controller.signal.aborted) setPollError(message(err))
      }
      if (!controller.signal.aborted) {
        timer = window.setTimeout(() => void poll(), 1500)
      }
    }
    timer = window.setTimeout(() => void poll(), 1500)
    return () => {
      controller.abort()
      if (timer) window.clearTimeout(timer)
    }
  }, [method, challenge.challengeToken, trustDevice])

  async function sendEmailCode() {
    const res = await request<{ ok: boolean; emailHint: string; cooldown: number }>('/auth/2fa/email/send', {
      method: 'POST',
      body: { challengeToken: challenge.challengeToken },
      anonymous: true,
    })
    setEmailSent(true)
    if (res.emailHint) setEmailHint(res.emailHint)
    setCooldown(res.cooldown || 60)
  }

  async function verifyCode() {
    const expected = sessionGeneration()
    const res = await request<LoginResult>('/auth/2fa/verify', {
      method: 'POST',
      body: {
        challengeToken: challenge.challengeToken,
        method,
        code: code.trim(),
        trustDevice,
        ...(android ? { client: 'android' } : {}),
      },
      anonymous: true,
    })
    await completeLogin(res, expected)
  }

  async function verifyPasskey() {
    const expected = sessionGeneration()
    const res = await authenticatePasskey({
      email,
      challengeToken: challenge.challengeToken,
      trustDevice,
    })
    await completeLogin(res, expected)
  }

  const trustRow = (
    <label className="bt-auth-remember-label g2fa-trust-row">
      <md-checkbox checked={trustDevice} onChange={() => setTrustDevice((v) => !v)} />
      <span>在此设备上不再询问（30 天内免二次验证）</span>
    </label>
  )

  return (
    <div className="g2fa-wrap">
      {(action.busy) && <md-linear-progress className="bt-card-progress" indeterminate />}
      <h1 className="bt-auth-title" style={{ marginBottom: 10 }}>两步验证</h1>
      <div className="g2fa-account-pill-wrap">
        <div className="g2fa-account-pill">
          <Icon name="account_circle" />
          <span className="mono">{email}</span>
        </div>
      </div>

      {challenge.riskLevel === 'high' && (
        <div className="g2fa-risk-banner is-high">
          <Icon name="gpp_maybe" />
          <span>
            检测到高风险登录（{challenge.riskReasons.join('、') || '异常环境'}），已强制要求二次验证并发送安全提醒。
          </span>
        </div>
      )}
      {challenge.riskLevel === 'medium' && (
        <div className="g2fa-risk-banner is-medium">
          <Icon name="shield" />
          <span>检测到新环境登录（{challenge.riskReasons.join('、') || '新设备/网络'}），请完成两步验证。</span>
        </div>
      )}

      {method === 'choose' ? (
        <div className="g2fa-body">
          <p className="g2fa-sub">选择验证身份的方式：</p>
          <div className="g2fa-method-list">
            {challenge.methods.map((m) => {
              const meta = METHOD_META[m]
              return (
                <button
                  key={m}
                  type="button"
                  className="g2fa-method-item"
                  onClick={() => {
                    setMethod(m)
                    setCode('')
                    setPollError('')
                    action.setError('')
                  }}
                >
                  <span className="g2fa-method-ico"><Icon name={meta.icon} /></span>
                  <span className="g2fa-method-copy">
                    <strong>{meta.title}</strong>
                    <span>{meta.desc(emailHint)}</span>
                  </span>
                  <span className="g2fa-method-arrow"><Icon name="chevron_right" /></span>
                </button>
              )
            })}
          </div>
          <div className="bt-auth-links-row g2fa-links">
            <button type="button" className="bt-auth-link-btn" onClick={onBack}>返回账号登录</button>
          </div>
        </div>
      ) : method === 'prompt' ? (
        <div className="g2fa-body">
          <div className="g2fa-prompt-stage">
            <div className="g2fa-number-ring">
              <span className="g2fa-number-val mono">{challenge.promptNumber}</span>
            </div>
            <div className="g2fa-prompt-title">查看您的手机或平板</div>
            <p className="g2fa-sub">
              我们已向 {challenge.promptDevices.length ? challenge.promptDevices.join('、') : '已登录设备'} 发送登录提示。
              请在提示中点按<strong>「是，是我本人」</strong>并选择数字 <strong className="mono">{challenge.promptNumber}</strong>。
            </p>
            {!pollError && (
              <div className="g2fa-waiting-pill">
                <span className="g2fa-pulse-dot" />
                <span>正在等待设备确认…</span>
              </div>
            )}
          </div>
          {trustRow}
          <ErrorText text={pollError || action.error} />
          <div className="bt-auth-links-row g2fa-links">
            <button type="button" className="bt-auth-link-btn" onClick={() => setMethod('choose')}>试试其他方式</button>
            <span className="bt-auth-links-sep" aria-hidden="true">|</span>
            <button type="button" className="bt-auth-link-btn" onClick={onBack}>返回登录</button>
          </div>
        </div>
      ) : method === 'passkey' ? (
        <div className="g2fa-body">
          <div className="g2fa-prompt-stage">
            <div className="g2fa-bio-circle"><Icon name="fingerprint" /></div>
            <div className="g2fa-prompt-title">验证通行密钥或生物指纹</div>
            <p className="g2fa-sub">请使用本机指纹、面容或 Windows Hello 完成身份核验。</p>
          </div>
          {trustRow}
          <ErrorText text={action.error} />
          <button
            type="button"
            className="g2fa-primary-btn"
            disabled={action.busy}
            onClick={() => void action.run(verifyPasskey)}
          >
            <Icon name="fingerprint" />
            <span>{action.busy ? '正在呼起生物识别…' : '验证生物指纹 / 通行密钥'}</span>
          </button>
          <div className="bt-auth-links-row g2fa-links">
            <button type="button" className="bt-auth-link-btn" onClick={() => setMethod('choose')}>试试其他方式</button>
            <span className="bt-auth-links-sep" aria-hidden="true">|</span>
            <button type="button" className="bt-auth-link-btn" onClick={onBack}>返回登录</button>
          </div>
        </div>
      ) : (
        <form
          className="g2fa-body"
          onSubmit={(e) => {
            e.preventDefault()
            void action.run(verifyCode)
          }}
        >
          <p className="g2fa-sub">
            {method === 'offline_code' && '打开手机或平板「安全性与登录 → 安全码」，即使设备离线也可生成 10 位验证码。'}
            {method === 'totp' && '请输入 Google Authenticator 等身份验证器中显示的当前 6 位动态码。'}
            {method === 'email' && `验证码将发送至 ${emailHint}（10 分钟内有效）。`}
            {method === 'backup' && '请输入您保存的 8 位一次性备用码（也兼容旧 16 位恢复码），每个码仅可用一次。'}
          </p>
          <div className="g2fa-code-row">
            <input
              type="text"
              className="g2fa-code-input mono"
              inputMode={method === 'backup' ? 'text' : 'numeric'}
              autoComplete="one-time-code"
              autoFocus
              required
              placeholder={
                method === 'offline_code'
                  ? '10 位离线安全码'
                  : method === 'backup'
                    ? '8 位备用码'
                    : '6 位数字验证码'
              }
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
            {method === 'email' && (
              <button
                type="button"
                className="g2fa-send-btn"
                disabled={cooldown > 0 || action.busy}
                onClick={() => void action.run(sendEmailCode)}
              >
                {cooldown > 0 ? `${cooldown}s` : emailSent ? '重新发送' : '发送验证码'}
              </button>
            )}
          </div>
          {trustRow}
          <ErrorText text={action.error} />
          <button type="submit" className="g2fa-primary-btn" disabled={action.busy}>
            {action.busy ? '正在验证…' : '验证并登录'}
          </button>
          <div className="bt-auth-links-row g2fa-links">
            <button type="button" className="bt-auth-link-btn" onClick={() => setMethod('choose')}>试试其他方式</button>
            <span className="bt-auth-links-sep" aria-hidden="true">|</span>
            <button type="button" className="bt-auth-link-btn" onClick={onBack}>返回登录</button>
          </div>
        </form>
      )}
    </div>
  )
}
