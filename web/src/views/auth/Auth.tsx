import { useState, type ReactNode } from 'react'
import { RequestError } from '../../api/client'
import { useAction } from '../../api/hooks'
import { ErrorText, Loading } from '../../components/Common'
import { Button, Field, Icon, Password, Submit } from '../../components/md'
import { android } from '../../platform/native'
import { authenticate, boot, configure, notify, useApp } from '../../stores/app'
import './auth.css'

function AuthLayout({
  title,
  subtitle,
  step,
  children,
}: {
  title: string
  subtitle: string
  step?: number
  children: ReactNode
}) {
  return (
    <main className="auth-screen">
      <section className="auth-card">
        <div className="auth-brand">
          <img src="/assets/logo.png" width="62" height="62" alt="辰林统一服务器管理" />
          <h1>{title}</h1>
          <p>{subtitle}</p>
          {step && (
            <div className="setup-steps" aria-label={`第 ${step} 步，共 2 步`}>
              <span className="active" />
              <span className={step === 2 ? 'active' : ''} />
              {step} / 2
            </div>
          )}
        </div>
        <div className="auth-content">{children}</div>
      </section>
    </main>
  )
}

function Setup() {
  const [step, setStep] = useState(1)
  const [setupToken, setToken] = useState('')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [siteTitle, setTitle] = useState('')
  const [later, setLater] = useState(true)
  const [locked, setLocked] = useState(false)
  const action = useAction()
  async function submit() {
    if (step === 1) {
      if (!name.trim()) throw new Error('请填写昵称')
      if (Array.from(password.trim()).length < 12) throw new Error('密码至少需要 12 个字符')
      if (password !== confirm) throw new Error('两次输入的密码不一致')
      setStep(2)
      return
    }
    try {
      await authenticate('/setup/init', {
        setupToken: setupToken.trim(),
        name: name.trim(),
        email: email.trim(),
        password,
        siteTitle: siteTitle.trim(),
      })
      if (!later) useApp.setState({ page: 'settings' })
      notify('初始化完成')
    } catch (error) {
      if (error instanceof RequestError && error.status === 409) setLocked(true)
      else setStep(1)
      throw error
    }
  }
  return (
    <AuthLayout
      step={step}
      title={step === 1 ? '创建所有者账号' : '设置工作空间'}
      subtitle={
        step === 1
          ? '首次使用辰林统一服务器管理。此账号拥有全部主机和团队权限。'
          : `${name}，可在接入主机后指定默认的终端连接。`
      }
    >
      <form
        className="stack"
        onSubmit={(event) => {
          event.preventDefault()
          void action.run(submit)
        }}
      >
        {step === 1 ? (
          <div className="stack" key="owner">
            <Field
              label="Setup Token"
              required
              autoComplete="off"
              type="password"
              autoFocus
              value={setupToken}
              onValue={setToken}
              hint="输入控制端启动日志中的一次性令牌或部署时指定的令牌"
            />
            <Field label="昵称" maxLength={64} required autoComplete="nickname" value={name} onValue={setName} />
            <Field label="邮箱" type="email" required autoComplete="username" value={email} onValue={setEmail} />
            <Password
              required
              autoComplete="new-password"
              minLength={12}
              value={password}
              onValue={setPassword}
              hint="至少 12 个字符，建议混合字母、数字和符号"
            />
            <Password
              label="确认密码"
              required
              autoComplete="new-password"
              minLength={12}
              value={confirm}
              onValue={setConfirm}
            />
          </div>
        ) : (
          <div className="stack" key="site">
            <Field
              label="站点标题（选填）"
              maxLength={80}
              autoFocus
              placeholder="辰林统一服务器管理"
              value={siteTitle}
              onValue={setTitle}
            />
            <label className="check">
              <input type="checkbox" checked={later} onChange={(event) => setLater(event.target.checked)} />
              稍后配置默认宿主机
            </label>
            <p className="muted">
              {later ? '创建后进入主机总览。' : '创建后进入系统设置，可接入主机并选择默认宿主机。'}
            </p>
          </div>
        )}
        <ErrorText text={action.error} />
        <div className="actions">
          {step === 2 && (
            <Button
              variant="text"
              disabled={action.busy}
              onClick={() => {
                setStep(1)
                action.setError('')
              }}
            >
              上一步
            </Button>
          )}
          {locked ? (
            <Button onClick={() => void boot()}>前往登录</Button>
          ) : (
            <Submit busy={action.busy}>{step === 1 ? '下一步' : '完成初始化'}</Submit>
          )}
        </div>
      </form>
    </AuthLayout>
  )
}

function Login() {
  const accounts = useApp((state) => state.accounts)
  const [email, setEmail] = useState(useApp.getState().email)
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [twoFactor, setTwoFactor] = useState(false)
  const action = useAction()
  async function submit() {
    try {
      await authenticate('/auth/login', {
        email: email.trim(),
        password,
        ...(twoFactor ? { code: code.trim() } : {}),
      })
    } catch (error) {
      if (error instanceof RequestError && error.code === 'totp_required' && !twoFactor) {
        setTwoFactor(true)
        return
      }
      throw error
    }
  }
  return (
    <AuthLayout
      title={twoFactor ? '两步验证' : '登录'}
      subtitle={twoFactor ? email : '继续访问「辰林统一服务器管理」'}
    >
      <form
        className="stack"
        onSubmit={(event) => {
          event.preventDefault()
          void action.run(submit)
        }}
      >
        {twoFactor ? (
          <Field
            key="code"
            label="动态验证码或备用码"
            autoFocus
            required
            autoComplete="one-time-code"
            value={code}
            onValue={setCode}
          />
        ) : (
          <>
            <Field
              label="邮箱"
              type="email"
              list="accounts"
              autoFocus={!email}
              required
              autoComplete="username"
              value={email}
              onValue={setEmail}
            />
            <datalist id="accounts">
              {accounts.map((value) => (
                <option key={value} value={value} />
              ))}
            </datalist>
            <Password
              autoFocus={!!useApp.getState().email}
              required
              autoComplete="current-password"
              value={password}
              onValue={setPassword}
            />
          </>
        )}
        <ErrorText text={action.error} />
        <div className="actions">
          {twoFactor && (
            <Button
              variant="text"
              onClick={() => {
                setTwoFactor(false)
                setCode('')
                action.setError('')
              }}
            >
              返回
            </Button>
          )}
          {android && <ChangeEndpoint />}
          <Submit busy={action.busy}>{twoFactor ? '验证并登录' : '登录'}</Submit>
        </div>
      </form>
    </AuthLayout>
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
  const [address, setAddress] = useState('')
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
  if (stage === 'setup') return <Setup />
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
