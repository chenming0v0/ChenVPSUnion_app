import { useCallback, useEffect, useMemo, useRef, useState, Fragment, type ReactNode } from 'react'
import { RequestError, currentOrigin, message, request, sessionGeneration } from '../../api/client'
import { useAction, useMobile } from '../../api/hooks'
import type { LoginChallenge, LoginResult } from '../../api/types'
import { ErrorText, Loading } from '../../components/Common'
import { Button, Field, Icon, Submit } from '../../components/md'
import { android } from '../../platform/native'
import { authenticatePasskey, isPasskeySupported } from '../../platform/passkey'
import { authenticate, boot, completeLogin, configure, finishSetup, useApp } from '../../stores/app'
import { TwoFactorChallenge } from './TwoFactorChallenge'
import './auth.css'
import './login.css'
import './mobile-auth.css'
import QRCode from 'qrcode'

function AuthLayout({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  return (
    <main className="auth-screen">
      <section className="auth-card">
        <div className="auth-brand">
          <img src="/assets/logo.png" width="62" height="62" alt="辰林统一服务器管理" />
          <h1>{title}</h1>
          <p>{subtitle}</p>
        </div>
        <div className="auth-content">{children}</div>
      </section>
    </main>
  )
}

const defaultTitle = '辰林统一服务器管理'
const defaultGroup = '辰林核心运维组'
function Brand() {
  return (
    <div className="bt-auth-brand-top">
      <div className="bt-auth-logo">
        <img src="/assets/logo.png" alt={defaultTitle} draggable={false} />
      </div>
    </div>
  )
}
function MobileFields({ children }: { children: ReactNode }) {
  return <div className="mobile-auth-fields">{children}</div>
}
function DesktopFields({ children }: { children: ReactNode }) {
  return <div className="desktop-auth-fields">{children}</div>
}
function AuthField({
  icon,
  label,
  caption,
  onValue,
  toggle,
  ...input
}: {
  icon: string
  label: string
  caption?: string
  onValue: (value: string) => void
  toggle?: () => void
} & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div className="login-field">
      <Icon name={icon} />
      <input aria-label={label} placeholder=" " {...input} onChange={(e) => onValue(e.target.value)} />
      <span>{caption || label}</span>
      {toggle && (
        <md-icon-button
          type="button"
          aria-label={input.type === 'password' ? '显示密码' : '隐藏密码'}
          onClick={toggle}
        >
          <Icon name={input.type === 'password' ? 'visibility' : 'visibility_off'} />
        </md-icon-button>
      )}
    </div>
  )
}
function RememberRow({
  enabled,
  change,
  centered = false,
  emailOnly = false,
}: {
  enabled: boolean
  change: (value: boolean) => void
  centered?: boolean
  emailOnly?: boolean
}) {
  return (
    <div className={`bt-auth-remember-row${centered ? ' centered' : ''}`}>
      <label className="bt-auth-remember-label">
        <md-checkbox checked={enabled} onChange={() => change(!enabled)} />
        <span>{emailOnly ? '下次自动填写账号' : '默认记住 30 天'}</span>
      </label>
      {!centered && (
        <span className="bt-auth-remember-hint">{emailOnly || enabled ? '30 天内免重登' : '仅本次会话有效'}</span>
      )}
    </div>
  )
}
function savedEmail() {
  return `cvu.email:${currentOrigin()}`
}
function rememberEmail(email: string, remember: boolean) {
  try {
    if (remember) localStorage.setItem(savedEmail(), email.trim())
    else localStorage.removeItem(savedEmail())
  } catch {
    /* 浏览器禁用本地存储时继续使用本次会话。 */
  }
}
function Setup() {
  const mobile = useMobile()
  const Fields = mobile ? MobileFields : DesktopFields
  const created = useApp((s) => s.stage === 'created')
  const [next, setNext] = useState(false)
  const step = created ? 3 : next ? 2 : 1
  const [remember, setRemember] = useState(false)
  const [setupToken, setToken] = useState('')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [visible, show] = useState(false)
  const [siteTitle, setTitle] = useState(defaultTitle)
  const [workgroup, setGroup] = useState(defaultGroup)
  const [later, setLater] = useState(true)
  const [locked, setLocked] = useState(false)
  const action = useAction()
  const length = Array.from(password.trim()).length
  const mix = /[a-z]/.test(password) && /[A-Z]/.test(password) && /\d/.test(password)
  const symbol = /[^a-zA-Z0-9]/.test(password)
  const score = !length ? 0 : length < 12 ? 1 : 2 + Number(mix) + Number(symbol)
  async function submit() {
    if (!next) {
      if (!name.trim()) throw new Error('请填写昵称')
      if (length < 12) throw new Error('密码至少需要 12 个字符')
      if (confirm !== password) throw new Error('两次输入的密码不一致')
      setNext(true)
      return
    }
    try {
      await authenticate('/setup/init', {
        setupToken: setupToken.trim(),
        name: name.trim(),
        email: email.trim(),
        password,
        siteTitle: siteTitle.trim(),
        workgroup: workgroup.trim(),
      })
      rememberEmail(email, remember)
      setPassword('')
      setConfirm('')
      setToken('')
    } catch (error) {
      if (error instanceof RequestError && error.status === 409) setLocked(true)
      else setNext(false)
      throw error
    }
  }
  return (
    <main className="auth-stage">
      <div className={`cvu-init-shell ${mobile ? 'is-mobile' : 'is-desktop'}`}>
        <Brand />
        <div className="cvu-init-card">
          {action.busy && <md-linear-progress className="bt-card-progress" indeterminate />}
          {!created && (
            <div className="cvu-init-head">
              <h1 className="cvu-init-title" aria-label="创建所有者账号">
                创建初始化所有者
              </h1>
              <div className="cvu-init-sub">
                检测到系统尚未创建账号，请配置唯一最高权限 Owner 账户，完成后建号接口将永久锁定。
              </div>
            </div>
          )}
          <div className="cvu-init-stepper" aria-label="初始化步骤">
            {['创建所有者', '站点与工作组', '完成锁定'].map((label, i) => (
              <Fragment key={label}>
                {i > 0 && <span className="cvu-init-step-line" />}
                <div
                  className={`cvu-init-step ${step === i + 1 ? 'active' : ''} ${step > i + 1 || created ? 'done' : ''}`}
                >
                  <span className="cvu-init-step-num">{step > i + 1 || created ? '✓' : i + 1}</span>
                  <span>{label}</span>
                </div>
              </Fragment>
            ))}
          </div>
          {created ? (
            <>
              <div className="cvu-init-done-hero">
                <div className="cvu-init-done-ico">
                  <Icon name="verified_user" />
                </div>
                <h1 className="cvu-init-title">初始化已完成</h1>
                <span className="status-pill ok">
                  <Icon name="lock" />
                  SETUP_LOCKED · 接口已锁定
                </span>
                <div className="cvu-init-sub">所有者账号已创建并写入首条审计日志，建号接口已永久锁定。</div>
              </div>
              <div className="cvu-init-kv-list">
                {Object.entries({
                  '所有者（Owner）': name,
                  登录邮箱: email,
                  控制台标题: siteTitle.trim() || defaultTitle,
                  默认工作组: workgroup.trim() || defaultGroup,
                  会话保持: '默认记住30天',
                }).map(([k, v]) => (
                  <div className="cvu-init-kv" key={k}>
                    <span>{k}</span>
                    <strong>{v}</strong>
                  </div>
                ))}
              </div>
              <div className="actions">
                <Button variant="primary" icon="dashboard" onClick={() => finishSetup(later)}>
                  进入控制台
                </Button>
              </div>
            </>
          ) : (
            <form
              className="cvu-init-section"
              onSubmit={(e) => {
                e.preventDefault()
                void action.run(submit)
              }}
            >
              {!next ? (
                <>
                  <div className="cvu-init-group">
                    <div className="cvu-init-switch-row">
                      <div className="cvu-init-switch-copy">
                        <span className="cvu-init-switch-title">防抢占安全令牌校验</span>
                        <span className="cvu-init-switch-desc">
                          请输入启动日志中的一次性令牌，建号完成后立即失效
                        </span>
                      </div>
                    </div>
                    <AuthField
                      label="Setup Token"
                      caption="初始化安全令牌"
                      placeholder="粘贴启动日志中的一次性令牌"
                      icon="key"
                      required
                      type="password"
                      autoComplete="off"
                      value={setupToken}
                      onValue={setToken}
                    />
                    <div className="cvu-init-token-foot">请粘贴控制端启动日志中的一次性令牌</div>
                  </div>
                  <Fields>
                    <div className="cvu-init-grid-2">
                      <AuthField
                        icon="badge"
                        label="昵称"
                        caption="所有者昵称"
                        placeholder="例如：林辰"
                        maxLength={64}
                        required
                        autoComplete="nickname"
                        value={name}
                        onValue={setName}
                      />
                      <AuthField
                        icon="mail"
                        label="邮箱"
                        caption="管理员邮箱"
                        placeholder="admin@chenlin.local"
                        required
                        type="email"
                        autoComplete="username"
                        value={email}
                        onValue={setEmail}
                      />
                    </div>
                    <AuthField
                      icon="lock"
                      label="所有者密码"
                      caption="所有者密码"
                      placeholder="至少 12 位，建议含大小写、数字与符号"
                      required
                      minLength={12}
                      type={visible ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={password}
                      onValue={setPassword}
                      toggle={() => show(!visible)}
                    />
                    <div className={`cvu-init-pwd-meter ${['', 'weak', 'fair', 'good', 'strong'][score]}`}>
                      <md-linear-progress value={score / 4} />
                      <div className="cvu-init-pwd-meta">
                        <span>强度：{['待设置', '较弱', '一般', '良好', '强'][score]}</span>
                        <span>
                          {length >= 12 ? '✓' : '○'} ≥12位 · {mix ? '✓' : '○'} 字母+数字 · {symbol ? '✓' : '○'}{' '}
                          符号
                        </span>
                      </div>
                    </div>
                    <AuthField
                      icon="verified_user"
                      label="确认密码"
                      caption="确认密码"
                      placeholder="再次输入所有者密码"
                      required
                      minLength={12}
                      type={visible ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={confirm}
                      onValue={setConfirm}
                    />
                  </Fields>
                  <RememberRow emailOnly enabled={remember} change={setRemember} />
                </>
              ) : (
                <>
                  <div className="cvu-init-grid-2">
                    <AuthField
                      icon="dns"
                      label="站点标题"
                      caption="控制台站点标题（选填）"
                      maxLength={80}
                      value={siteTitle}
                      onValue={setTitle}
                    />
                    <AuthField
                      icon="groups"
                      label="默认工作组名称"
                      caption="默认工作组名称（选填）"
                      maxLength={64}
                      value={workgroup}
                      onValue={setGroup}
                    />
                  </div>
                  <div className="cvu-init-group">
                    <label className="cvu-init-switch-row">
                      <span className="cvu-init-switch-copy">
                        <span className="cvu-init-switch-title">稍后配置默认部署宿主机</span>
                        <span className="cvu-init-switch-desc">初始化时不添加主机。关闭后，进入控制台时将打开系统设置。</span>
                      </span>
                      <md-switch
                        aria-label="稍后配置默认宿主机"
                        selected={later}
                        onChange={() => setLater(!later)}
                      />
                    </label>
                  </div>
                  <div className="cvu-init-group">
                    <div className="cvu-init-summary-title">
                      <Icon name="task_alt" />
                      {mobile ? '提交后将执行以下操作' : '提交后将执行以下事务'}
                    </div>
                    <ul className="cvu-init-summary-list">
                      <li>
                        创建唯一{mobile ? <> <strong>所有者</strong></> : <> <strong>Owner（所有者）</strong></>}：{name}（<span className="mono">{email}</span>）
                      </li>
                      <li>建立默认工作组 <strong>{workgroup.trim() || defaultGroup}</strong> 与首条审计日志</li>
                      {mobile ? (
                        <li>签发初始会话（<strong>默认记住 30 天</strong>）并支持手机扫码登录</li>
                      ) : (
                        <li>签发 30 天初始会话（<strong>{remember ? '本机记住邮箱' : '本机不保存邮箱'}</strong>），完成后可进入控制台</li>
                      )}
                      <li>永久锁定{mobile ? '初始化接口' : ''} <span className="mono">/api/v1/setup/init</span>{!mobile && '，后续成员由所有者在团队与权限中创建'}</li>
                    </ul>
                  </div>
                </>
              )}
              <ErrorText text={action.error} />
              <div className="cvu-init-actions">
                {next ? (
                  <Button
                    variant="text"
                    disabled={action.busy}
                    onClick={() => {
                      setNext(false)
                      action.setError('')
                    }}
                  >
                    上一步
                  </Button>
                ) : android ? (
                  <ChangeEndpoint />
                ) : (
                  <span />
                )}
                {locked ? (
                  <Button onClick={() => void boot()}>前往登录</Button>
                ) : (
                  <Submit busy={action.busy}>{next ? '完成初始化' : '下一步'}</Submit>
                )}
              </div>
            </form>
          )}
        </div>
      </div>
    </main>
  )
}
interface QrCreateResponse {
  token: string
  secret: string
  code: string
  qrPayload: string
  expiresIn: number
  expiresAt: number
}

interface QrPollResponse {
  status: 'waiting' | 'scanned' | 'expired' | 'rejected' | 'confirmed'
  expiresIn?: number
  scannerDevice?: string
  session?: LoginResult
}

function QrMatrixSvg({ payload }: { payload: string }) {
  const svg = useMemo(() => {
    if (!payload) return null
    try {
      const qr = QRCode.create(payload, { errorCorrectionLevel: 'H' })
      const size = qr.modules.size
      const data = qr.modules.data
      const parts: string[] = []
      for (let r = 0; r < size; r += 1) {
        const offset = r * size
        for (let c = 0; c < size; c += 1) {
          if (data[offset + c]) parts.push(`M${c} ${r}h1v1h-1z`)
        }
      }
      return { size, path: parts.join('') }
    } catch {
      return null
    }
  }, [payload])

  if (!svg) return <span className="bt-auth-qr-loading">二维码生成中</span>
  return (
    <svg
      className="bt-auth-qr-svg"
      viewBox={`0 0 ${svg.size} ${svg.size}`}
      shapeRendering="crispEdges"
      role="img"
      aria-label="辰林APP扫码登录二维码"
    >
      <rect width={svg.size} height={svg.size} fill="#ffffff" />
      <path d={svg.path} fill="#111318" />
    </svg>
  )
}

function Login() {
  const mobile = useMobile()
  const Fields = mobile ? MobileFields : DesktopFields
  const [mode, setMode] = useState<'password' | 'qr'>('password')
  const [cornerTipVisible, setCornerTipVisible] = useState(true)
  const [qrStatus, setQrStatus] = useState<'waiting' | 'scanned' | 'expired' | 'rejected' | 'confirmed'>('waiting')
  const [qrSession, setQrSession] = useState<QrCreateResponse | null>(null)
  const [qrSecondsLeft, setQrSecondsLeft] = useState(120)
  const [scannerDevice, setScannerDevice] = useState('')
  const [qrError, setQrError] = useState('')
  const qrGenRef = useRef(0)

  const accounts = useApp((s) => s.accounts)
  const [saved] = useState(() => {
    try {
      return localStorage.getItem(savedEmail()) || ''
    } catch {
      return ''
    }
  })
  const [remember, setRemember] = useState(true)
  const rememberRef = useRef(remember)
  rememberRef.current = remember
  const [email, setEmail] = useState(useApp.getState().email || saved)
  const [password, setPassword] = useState('')
  const [visible, show] = useState(false)
  const [code, setCode] = useState('')
  const [twoFactor, verify] = useState(false)
  const [challenge, setChallenge] = useState<LoginChallenge | null>(null)
  const action = useAction()

  const createQrSession = useCallback(async () => {
    const gen = ++qrGenRef.current
    setQrError('')
    setScannerDevice('')
    setQrStatus('waiting')
    setQrSecondsLeft(120)
    try {
      const created = await request<QrCreateResponse>('/auth/qr/create', {
        method: 'POST',
        body: { remember: rememberRef.current },
        anonymous: true,
      })
      if (gen !== qrGenRef.current) return
      setQrSession(created)
      setQrSecondsLeft(created.expiresIn || 120)
      setQrStatus('waiting')
    } catch (err) {
      if (gen !== qrGenRef.current) return
      setQrError(message(err))
      setQrStatus('expired')
      setQrSecondsLeft(0)
    }
  }, [])

  useEffect(() => {
    if (mode !== 'qr') {
      qrGenRef.current += 1
      return
    }
    void createQrSession()
    return () => {
      qrGenRef.current += 1
    }
  }, [mode, createQrSession])

  useEffect(() => {
    if (mode !== 'qr' || qrStatus !== 'waiting' || !qrSession) return
    const timer = window.setInterval(() => {
      setQrSecondsLeft((left) => {
        if (left <= 1) {
          setQrStatus('expired')
          return 0
        }
        return left - 1
      })
    }, 1000)
    return () => window.clearInterval(timer)
  }, [mode, qrStatus, qrSession])

  useEffect(() => {
    if (mode !== 'qr' || !qrSession) return
    if (qrStatus !== 'waiting' && qrStatus !== 'scanned') return
    const gen = qrGenRef.current
    const controller = new AbortController()
    let timer: number | undefined

    const poll = async () => {
      if (controller.signal.aborted || gen !== qrGenRef.current) return
      try {
        const expected = sessionGeneration()
        const res = await request<QrPollResponse>('/auth/qr/poll', {
          method: 'POST',
          body: {
            token: qrSession.token,
            secret: qrSession.secret,
            remember: rememberRef.current,
            ...(android ? { client: 'android' } : {}),
          },
          anonymous: true,
          signal: controller.signal,
        })
        if (controller.signal.aborted || gen !== qrGenRef.current) return
        if (res.status === 'confirmed' && res.session) {
          setQrStatus('confirmed')
          await completeLogin(res.session, expected)
          return
        }
        if (res.status === 'scanned') {
          setQrStatus('scanned')
          if (res.scannerDevice) setScannerDevice(res.scannerDevice)
        } else if (res.status === 'expired') {
          setQrStatus('expired')
          setQrSecondsLeft(0)
          return
        } else if (res.status === 'rejected') {
          setQrStatus('rejected')
          setQrSecondsLeft(0)
          return
        } else if (typeof res.expiresIn === 'number') {
          setQrSecondsLeft((prev) => (Math.abs(prev - res.expiresIn!) > 3 ? res.expiresIn! : prev))
        }
      } catch (err) {
        if (controller.signal.aborted || gen !== qrGenRef.current) return
        if (err instanceof RequestError && err.status === 0) {
          setQrError(err.message)
        }
      }
      if (!controller.signal.aborted && gen === qrGenRef.current) {
        timer = window.setTimeout(() => void poll(), 1500)
      }
    }

    timer = window.setTimeout(() => void poll(), 1500)
    return () => {
      controller.abort()
      if (timer) window.clearTimeout(timer)
    }
  }, [mode, qrStatus, qrSession])

  function toggleMode() {
    setMode((prev) => (prev === 'password' ? 'qr' : 'password'))
    setCornerTipVisible(true)
    action.setError('')
    setQrError('')
  }

  async function submit() {
    try {
      await authenticate('/auth/login', {
        email: email.trim(),
        password,
        remember,
        ...(twoFactor ? { code: code.trim() } : {}),
      })
      rememberEmail(email, remember)
    } catch (error) {
      if (error instanceof RequestError && error.code === 'totp_required' && !twoFactor) {
        if (error.data && typeof error.data.challengeToken === 'string') {
          setChallenge({
            challengeToken: error.data.challengeToken,
            methods: (error.data.methods as LoginChallenge['methods']) || ['totp'],
            defaultMethod: (error.data.defaultMethod as LoginChallenge['defaultMethod']) || 'totp',
            promptNumber: Number(error.data.promptNumber) || 42,
            promptDevices: (error.data.promptDevices as string[]) || [],
            emailHint: String(error.data.emailHint || email),
            riskLevel: (error.data.riskLevel as LoginChallenge['riskLevel']) || 'low',
            riskScore: Number(error.data.riskScore) || 0,
            riskReasons: (error.data.riskReasons as string[]) || [],
            expiresIn: Number(error.data.expiresIn) || 300,
          })
          return
        }
        verify(true)
        return
      }
      throw error
    }
  }

  async function passkeySignIn() {
    const expected = sessionGeneration()
    const res = await authenticatePasskey({
      email: email.trim() || undefined,
      remember,
      trustDevice: true,
    })
    if (res.user?.email) rememberEmail(res.user.email, remember)
    await completeLogin(res, expected)
  }

  const switchAction = mode === 'password' ? 'bt-switch-qr' : 'bt-switch-password'
  const switchLabel = mode === 'password' ? '切换扫码登录' : '切换账号登录'

  return (
    <main className="auth-stage">
      <div className={`bt-auth-wrap ${mobile ? 'is-mobile' : 'is-desktop'}`}>
        <Brand />
        <div className="bt-auth-card">
          {(action.busy || (mode === 'qr' && qrStatus === 'confirmed')) && (
            <md-linear-progress className="bt-card-progress" indeterminate />
          )}
          {!twoFactor && (
            <div className={`bt-auth-corner-switch${cornerTipVisible ? ' show-tip' : ''}`}>
              <button
                type="button"
                className="bt-auth-corner-tip"
                data-action={switchAction}
                onClick={toggleMode}
              >
                {switchLabel}
              </button>
              <md-icon-button
                className="bt-auth-corner-icon-btn"
                type="button"
                data-action={switchAction}
                aria-label={switchLabel}
                title={switchLabel}
                onClick={toggleMode}
              >
                <Icon name={mode === 'password' ? 'qr_code_2' : 'person'} />
              </md-icon-button>
            </div>
          )}
          {challenge ? (
            <TwoFactorChallenge
              email={email.trim()}
              challenge={challenge}
              onBack={() => {
                setChallenge(null)
                action.setError('')
              }}
            />
          ) : mode === 'qr' && !twoFactor ? (
            <QrLogin
              mobile={mobile}
              status={qrStatus}
              payload={qrSession?.qrPayload || ''}
              seconds={qrSecondsLeft}
              code={qrSession?.code || '------'}
              scannerDevice={scannerDevice}
              error={qrError}
              refresh={() => void createQrSession()}
              remember={remember}
              onRememberChange={setRemember}
            />
          ) : (
            <>
              <h1 className="bt-auth-title">{twoFactor ? '两步验证' : defaultTitle}</h1>
              <form
                className="bt-auth-form"
                onSubmit={(e) => {
                  e.preventDefault()
                  void action.run(submit)
                }}
              >
                {twoFactor ? (
                  <AuthField
                    key="code"
                    icon="verified_user"
                    label="动态验证码或备用码"
                    autoComplete="one-time-code"
                    required
                    autoFocus
                    value={code}
                    onValue={setCode}
                  />
                ) : (
                  <>
                    <Fields>
                      <AuthField
                        icon="person"
                        label="邮箱"
                        caption="账号"
                        placeholder="输入邮箱或管理员账号"
                        type="email"
                        autoComplete="username"
                        list="accounts"
                        value={email}
                        onValue={(val) => {
                          setEmail(val)
                          if (cornerTipVisible) setCornerTipVisible(false)
                        }}
                        required
                      />
                      <datalist id="accounts">
                        {accounts.map((value) => (
                          <option key={value} value={value} />
                        ))}
                      </datalist>
                      <AuthField
                        icon="lock"
                        label="密码"
                        placeholder="输入登录密码"
                        type={visible ? 'text' : 'password'}
                        value={password}
                        onValue={(val) => {
                          setPassword(val)
                          if (cornerTipVisible) setCornerTipVisible(false)
                        }}
                        required
                        autoComplete="current-password"
                        toggle={() => show(!visible)}
                      />
                    </Fields>
                    <RememberRow
                      enabled={remember}
                      change={(state) => {
                        setRemember(state)
                        if (!state) rememberEmail(email, false)
                      }}
                    />
                  </>
                )}
                <ErrorText text={action.error} />
                <Submit busy={action.busy}>{twoFactor ? '验证并登录' : '登录'}</Submit>
                {!twoFactor && isPasskeySupported() && (
                  <>
                    <div className="g2fa-or-divider"><span>或</span></div>
                    <button
                      type="button"
                      className="g2fa-passkey-btn"
                      disabled={action.busy}
                      onClick={() => void action.run(passkeySignIn)}
                    >
                      <Icon name="fingerprint" />
                      <span>使用通行密钥 / 生物指纹登录</span>
                    </button>
                  </>
                )}
                <div className="bt-auth-links-row">
                  {twoFactor ? (
                    <Button
                      variant="text"
                      onClick={() => {
                        verify(false)
                        setCode('')
                        action.setError('')
                      }}
                    >
                      返回
                    </Button>
                  ) : (
                    <>
                      {android && <ChangeEndpoint />}
                      <Button
                        className="bt-auth-link-tbtn"
                        variant="text"
                        onClick={() => action.setError('无法登录请联系系统所有者（Owner）核查账号状态。')}
                      >
                        无法登录？联系管理员
                      </Button>
                      <span className="bt-auth-links-sep" aria-hidden="true">|</span>
                      <Button
                        className="bt-auth-link-tbtn"
                        variant="text"
                        onClick={() =>
                          action.setError('请联系管理员重置密码，或通过 SSH 恢复命令重置所有者凭证。')
                        }
                      >
                        忘记密码
                      </Button>
                    </>
                  )}
                </div>
              </form>
            </>
          )}
        </div>
      </div>
    </main>
  )
}

function QrLogin({
  mobile,
  status,
  payload,
  seconds,
  code,
  scannerDevice,
  error,
  refresh,
  remember,
  onRememberChange,
}: {
  mobile: boolean
  status: 'waiting' | 'scanned' | 'expired' | 'rejected' | 'confirmed'
  payload: string
  seconds: number
  code: string
  scannerDevice: string
  error: string
  refresh: () => void
  remember: boolean
  onRememberChange: (value: boolean) => void
}) {
  const qrDim = status !== 'waiting'
  const isWarning = status === 'expired' || status === 'rejected'
  return (
    <section className={`bt-auth-qr-stage ${mobile ? 'is-mobile' : ''}`} aria-label="扫码登录">
      <h1 className="bt-auth-title">辰林APP扫码登录</h1>
      <div className={`bt-auth-qr-frame ${qrDim ? 'is-dim' : ''}`}>
        <QrMatrixSvg payload={payload} />
        {!qrDim && (
          <span className="bt-auth-qr-logo">
            <img src="/assets/logo.png" alt="" draggable={false} />
          </span>
        )}
        {qrDim && (
          <div className={`bt-auth-qr-overlay${isWarning ? ' is-warning' : ''}`}>
            <Icon
              name={
                status === 'expired'
                  ? 'history'
                  : status === 'rejected'
                    ? 'block'
                    : status === 'scanned'
                      ? 'verified'
                      : 'check_circle'
              }
            />
            <div className="bt-auth-qr-overlay-title">
              {status === 'expired'
                ? '二维码已过期'
                : status === 'rejected'
                  ? '已拒绝此次登录'
                  : status === 'scanned'
                    ? '已扫码 · 待确认'
                    : '授权成功，正在进入...'}
            </div>
            {status === 'scanned' && <div>请在手机端点击「确认登录」</div>}
            {(status === 'expired' || status === 'rejected') && (
              <Button variant="tonal" onClick={refresh}>
                点击刷新
              </Button>
            )}
          </div>
        )}
      </div>

      <div className="bt-auth-qr-status">
        {status === 'waiting' ? (
          <>
            <div>打开手机端「安全性与登录 → 扫描登录」</div>
            <div>
              有效期 <span className="mono">{seconds}s</span> · 令牌 <span className="mono">{code}</span>
            </div>
          </>
        ) : status === 'scanned' ? (
          <>
            <div className="ok">已在 {scannerDevice || '辰林APP'} 完成扫码</div>
            <div>确认后将{remember ? '默认记住30天' : '仅在本次会话保持登录'}</div>
          </>
        ) : status === 'expired' ? (
          <div>{error || '为保障账号安全，二维码每 2 分钟自动失效'}</div>
        ) : status === 'rejected' ? (
          <div>手机端已拒绝本次扫码授权，请刷新后重试</div>
        ) : (
          <div className="ok">身份已核验，正在同步会话凭证…</div>
        )}
      </div>

      <RememberRow enabled={remember} change={onRememberChange} centered />

      {status === 'waiting' && (
        <div className="bt-auth-qr-refresh-row">
          <Button variant="outline" icon="refresh" onClick={refresh}>
            刷新二维码
          </Button>
        </div>
      )}
    </section>
  )
}

function ChangeEndpoint() {
  return (
    <Button variant="text" onClick={() => useApp.setState({ stage: 'configure' })}>
      控制端地址
    </Button>
  )
}
function Endpoint() {
  const [address, setAddress] = useState(currentOrigin)
  const action = useAction()
  return (
    <AuthLayout title="连接控制端" subtitle="辰林统一服务器管理">
      <form
        className="stack"
        onSubmit={(event) => {
          event.preventDefault()
          void action.run(() => configure(address))
        }}
      >
        <Field
          type="url"
          autoFocus
          required
          label="HTTPS 控制端地址"
          placeholder="https://"
          value={address}
          onValue={setAddress}
        />
        <ErrorText text={action.error} />
        <div className="actions">
          <Submit busy={action.busy}>连接</Submit>
        </div>
      </form>
    </AuthLayout>
  )
}

export function Auth() {
  const stage = useApp((state) => state.stage)
  const error = useApp((state) => state.error)
  if (stage === 'setup' || stage === 'created') return <Setup />
  if (stage === 'login') return <Login />
  if (stage === 'configure') return <Endpoint />
  if (stage === 'error')
    return (
      <AuthLayout title="连接失败" subtitle={error}>
        <div className="actions">
          {android && <ChangeEndpoint />}
          <Button variant="primary" onClick={() => void boot()}>
            <Icon name="refresh" />
            重试
          </Button>
        </div>
      </AuthLayout>
    )
  return (
    <main className="auth-screen">
      <Loading label="正在连接控制端" />
    </main>
  )
}
