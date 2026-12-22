import { useState, Fragment, type ReactNode } from 'react'
import { RequestError, currentOrigin } from '../../api/client'
import { useAction, useMobile } from '../../api/hooks'
import { ErrorText, Loading } from '../../components/Common'
import { Button, Field, Icon, Submit } from '../../components/md'
import { android } from '../../platform/native'
import { authenticate, boot, configure, finishSetup, useApp } from '../../stores/app'
import './auth.css'
import './login.css'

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
function RememberEmail({ enabled, change }: { enabled: boolean; change: (value: boolean) => void }) {
  return (
    <div className="bt-auth-remember-row">
      <label className="bt-auth-remember-label">
        <md-checkbox checked={enabled} onChange={() => change(!enabled)} />
        <span>记住账号</span>
      </label>
      <span className="bt-auth-remember-hint">仅在本机保存邮箱</span>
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
                <div className="cvu-init-sub">所有者账号已创建并写入首条审计日志。</div>
              </div>
              <div className="cvu-init-kv-list">
                {Object.entries({
                  '所有者（Owner）': name,
                  登录邮箱: email,
                  控制台标题: siteTitle.trim() || defaultTitle,
                  默认工作组: workgroup.trim() || defaultGroup,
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
                        <span className="cvu-init-switch-title">防抢占 Setup Token 校验</span>
                        <span className="cvu-init-switch-desc">
                          请输入启动日志中的一次性令牌，建号完成后立即失效
                        </span>
                      </div>
                    </div>
                    <AuthField
                      label="Setup Token"
                      caption="初始化安全令牌（CVU_SETUP_TOKEN） *"
                      icon="key"
                      required
                      type="password"
                      autoComplete="off"
                      value={setupToken}
                      onValue={setToken}
                    />
                    <div className="cvu-init-token-foot">请粘贴控制端启动日志中的一次性令牌</div>
                  </div>
                  <div className="cvu-init-grid-2">
                    <AuthField
                      icon="badge"
                      label="昵称"
                      caption="所有者昵称 *"
                      maxLength={64}
                      required
                      autoComplete="nickname"
                      value={name}
                      onValue={setName}
                    />
                    <AuthField
                      icon="mail"
                      label="邮箱"
                      caption="管理员账号 / 邮箱 *"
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
                    caption="所有者密码 *"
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
                    caption="确认密码 *"
                    required
                    minLength={12}
                    type={visible ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={confirm}
                    onValue={setConfirm}
                  />
                  <RememberEmail enabled={remember} change={setRemember} />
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
                      提交后将执行以下事务
                    </div>
                    <ul className="cvu-init-summary-list">
                      <li>
                        创建唯一 <strong>Owner（所有者）</strong>：{name}（<span className="mono">{email}</span>）
                      </li>
                      <li>建立默认工作组 <strong>{workgroup.trim() || defaultGroup}</strong> 与首条审计日志</li>
                      <li>签发初始会话（<strong>{remember ? '本机记住邮箱' : '本机不保存邮箱'}</strong>），完成后可进入控制台</li>
                      <li>永久锁定 <span className="mono">/api/v1/setup/init</span>，后续成员由所有者在团队与权限中创建</li>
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
function Login() {
  const mobile = useMobile()
  const accounts = useApp((s) => s.accounts)
  const [saved] = useState(() => {
    try {
      return localStorage.getItem(savedEmail()) || ''
    } catch {
      return ''
    }
  })
  const [remember, setRemember] = useState(!!saved)
  const [email, setEmail] = useState(useApp.getState().email || saved)
  const [password, setPassword] = useState('')
  const [visible, show] = useState(false)
  const [code, setCode] = useState('')
  const [twoFactor, verify] = useState(false)
  const action = useAction()
  async function submit() {
    try {
      await authenticate('/auth/login', {
        email: email.trim(),
        password,
        ...(twoFactor ? { code: code.trim() } : {}),
      })
      rememberEmail(email, remember)
    } catch (error) {
      if (error instanceof RequestError && error.code === 'totp_required' && !twoFactor) {
        verify(true)
        return
      }
      throw error
    }
  }
  return (
    <main className="auth-stage">
      <div className={`bt-auth-wrap ${mobile ? 'is-mobile' : 'is-desktop'}`}>
        <Brand />
        <div className="bt-auth-card">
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
                <AuthField
                  icon="person"
                  label="邮箱"
                  caption="账号"
                  type="email"
                  autoComplete="username"
                  list="accounts"
                  value={email}
                  onValue={setEmail}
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
                  type={visible ? 'text' : 'password'}
                  value={password}
                  onValue={setPassword}
                  required
                  autoComplete="current-password"
                  toggle={() => show(!visible)}
                />
                <RememberEmail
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
                    onClick={() => action.setError('请输入管理员分配的邮箱，忘记密码时请联系管理员重置。')}
                  >
                    无法登录？联系管理员
                  </Button>
                </>
              )}
            </div>
          </form>
        </div>
      </div>
    </main>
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
