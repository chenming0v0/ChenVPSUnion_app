import { useEffect, useState } from 'react'
import { request, send } from '../../api/client'
import { useAction } from '../../api/hooks'
import type { MailSettingsConfig } from '../../api/types'
import { ErrorText } from '../../components/Common'
import { Icon } from '../../components/md'
import { notify, useProfile } from '../../stores/app'

const PRESETS: { id: string; label: string; host: string; port: number; security: 'ssl' | 'starttls' | 'none' }[] = [
  { id: 'qq', label: 'QQ 邮箱', host: 'smtp.qq.com', port: 465, security: 'ssl' },
  { id: '163', label: '163 邮箱', host: 'smtp.163.com', port: 465, security: 'ssl' },
  { id: 'gmail', label: 'Gmail', host: 'smtp.gmail.com', port: 587, security: 'starttls' },
  { id: 'ali', label: '阿里企业邮', host: 'smtp.qiye.aliyun.com', port: 465, security: 'ssl' },
  { id: 'custom', label: '自定义 SMTP', host: '', port: 465, security: 'ssl' },
]

export function MailSettings() {
  const { user } = useProfile()
  const [form, setForm] = useState<MailSettingsConfig>({
    enabled: false,
    host: '',
    port: 465,
    security: 'ssl',
    username: '',
    password: '',
    hasPassword: false,
    fromName: '辰林统一服务器管理',
    fromEmail: '',
    riskAlertEnabled: true,
  })
  const [preset, setPreset] = useState('custom')
  const [showPwd, setShowPwd] = useState(false)
  const [clearPwd, setClearPwd] = useState(false)
  const [testTo, setTestTo] = useState(user.email || '')
  const [testResult, setTestResult] = useState('')
  const [loaded, setLoaded] = useState(false)
  const saveAction = useAction()
  const testAction = useAction()

  useEffect(() => {
    let active = true
    request<MailSettingsConfig>('/settings/mail')
      .then((cfg) => {
        if (!active) return
        setForm({ ...cfg, password: '' })
        const hit = PRESETS.find((p) => p.host && p.host === cfg.host)
        setPreset(hit ? hit.id : 'custom')
        setLoaded(true)
      })
      .catch(() => {
        if (active) setLoaded(true)
      })
    return () => {
      active = false
    }
  }, [])

  function applyPreset(p: (typeof PRESETS)[number]) {
    setPreset(p.id)
    if (p.id !== 'custom') {
      setForm((prev) => ({ ...prev, host: p.host, port: p.port, security: p.security }))
    }
  }

  async function save() {
    const saved = await send<MailSettingsConfig>(
      '/settings/mail',
      {
        enabled: form.enabled,
        host: form.host.trim(),
        port: Number(form.port) || 465,
        security: form.security,
        username: form.username.trim(),
        password: form.password || '',
        clearPassword: clearPwd,
        fromName: form.fromName.trim(),
        fromEmail: form.fromEmail.trim(),
        riskAlertEnabled: form.riskAlertEnabled,
      },
      'PUT',
    )
    setForm({ ...saved, password: '' })
    setClearPwd(false)
    notify('邮件发信配置已加密保存')
  }

  async function sendTest() {
    setTestResult('')
    await send('/settings/mail/test', {
      to: testTo.trim(),
      config: {
        enabled: true,
        host: form.host.trim(),
        port: Number(form.port) || 465,
        security: form.security,
        username: form.username.trim(),
        password: form.password || '',
        fromName: form.fromName.trim(),
        fromEmail: form.fromEmail.trim(),
        riskAlertEnabled: form.riskAlertEnabled,
      },
    })
    setTestResult(`已向 ${testTo.trim()} 发送测试邮件，请查收收件箱或垃圾箱`)
    notify('测试邮件发送成功')
  }

  return (
    <section className="m3-settings-card d-mail-card" aria-label="邮件发信服务配置">
      <div className="m3-settings-section-head">
        <div className="m3-settings-section-heading">
          <h2 className="m3-settings-section-title">邮件发信服务（SMTP）</h2>
          <div className="m3-settings-section-desc">
            仅桌面端网页可见 · 用于发送两步验证邮箱验证码与异常登录安全提醒（手机 APP 隐藏此配置）。
          </div>
        </div>
        <div className="ai-gw-head-acts">
          <span className={`status-pill ${form.enabled ? 'ok' : 'neutral'}`}>
            {form.enabled ? '已启用' : '未启用'}
          </span>
          <md-switch
            aria-label="启用邮件发信服务"
            selected={form.enabled}
            onChange={() => setForm((prev) => ({ ...prev, enabled: !prev.enabled }))}
          />
        </div>
      </div>

      <div className="d-mail-presets" role="group" aria-label="常见 SMTP 服务商预设">
        {PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            className={`term-key-tag ${preset === p.id ? 'active' : ''}`}
            onClick={() => applyPreset(p)}
          >
            {p.label}
          </button>
        ))}
      </div>

      <div className="d-mail-form-grid">
        <label className="ai-gw-field">
          <span className="ai-gw-label">SMTP 服务器地址</span>
          <input
            type="text"
            className="ai-gw-input mono"
            value={form.host}
            disabled={!loaded}
            placeholder="如 smtp.qq.com"
            spellCheck={false}
            autoComplete="off"
            onChange={(e) => setForm((prev) => ({ ...prev, host: e.target.value }))}
          />
        </label>

        <label className="ai-gw-field">
          <span className="ai-gw-label">端口</span>
          <input
            type="number"
            className="ai-gw-input mono"
            value={form.port}
            min={1}
            max={65535}
            onChange={(e) => setForm((prev) => ({ ...prev, port: Number(e.target.value) || 465 }))}
          />
        </label>

        <label className="ai-gw-field">
          <span className="ai-gw-label">加密方式</span>
          <select
            className="ai-gw-input"
            value={form.security}
            onChange={(e) =>
              setForm((prev) => ({ ...prev, security: e.target.value as MailSettingsConfig['security'] }))
            }
          >
            <option value="ssl">SSL / TLS（推荐 465）</option>
            <option value="starttls">STARTTLS（推荐 587）</option>
            <option value="none">无加密（仅内网 25）</option>
          </select>
        </label>

        <label className="ai-gw-field">
          <span className="ai-gw-label">发信账号</span>
          <input
            type="text"
            className="ai-gw-input mono"
            value={form.username}
            placeholder="完整邮箱地址"
            spellCheck={false}
            autoComplete="off"
            onChange={(e) => setForm((prev) => ({ ...prev, username: e.target.value }))}
          />
        </label>

        <div className="ai-gw-field">
          <span className="ai-gw-label">
            SMTP 授权码 / 密码{form.hasPassword && !clearPwd ? '（已加密保存，留空不修改）' : ''}
          </span>
          <div className="ai-key-input-wrap">
            <input
              type={showPwd ? 'text' : 'password'}
              className="ai-gw-input mono"
              value={form.password || ''}
              placeholder={form.hasPassword ? '已保存，如需更换请重新输入' : '输入邮箱 SMTP 授权码或密码'}
              spellCheck={false}
              autoComplete="new-password"
              onChange={(e) => {
                setClearPwd(false)
                setForm((prev) => ({ ...prev, password: e.target.value }))
              }}
            />
            <button
              type="button"
              className="ai-key-eye-btn"
              aria-label={showPwd ? '隐藏授权码' : '查看授权码'}
              onClick={() => setShowPwd((v) => !v)}
            >
              <Icon name={showPwd ? 'visibility_off' : 'visibility'} />
            </button>
          </div>
        </div>

        <label className="ai-gw-field">
          <span className="ai-gw-label">发件人名称</span>
          <input
            type="text"
            className="ai-gw-input"
            value={form.fromName}
            placeholder="辰林统一服务器管理"
            onChange={(e) => setForm((prev) => ({ ...prev, fromName: e.target.value }))}
          />
        </label>

        <label className="ai-gw-field d-mail-col-span">
          <span className="ai-gw-label">发件人邮箱</span>
          <input
            type="email"
            className="ai-gw-input mono"
            value={form.fromEmail}
            placeholder="与发信账号一致或已验证的域名发件邮箱"
            spellCheck={false}
            autoComplete="off"
            onChange={(e) => setForm((prev) => ({ ...prev, fromEmail: e.target.value }))}
          />
        </label>
      </div>

      <div className="m3-settings-toggle-card">
        <div>
          <div className="m3-settings-field-label">异常 / 新设备登录邮件提醒</div>
          <div className="m3-settings-field-help">
            当风控检测到高风险新环境或连续登录失败时，自动发送安全警报至账号邮箱与辅助邮箱
          </div>
        </div>
        <md-switch
          aria-label="异常登录邮件提醒"
          selected={form.riskAlertEnabled}
          onChange={() => setForm((prev) => ({ ...prev, riskAlertEnabled: !prev.riskAlertEnabled }))}
        />
      </div>

      <div className="d-mail-test-row">
        <input
          type="email"
          className="ai-gw-input mono grow"
          aria-label="测试收件邮箱"
          value={testTo}
          placeholder="输入测试收件邮箱地址"
          spellCheck={false}
          autoComplete="off"
          onChange={(e) => setTestTo(e.target.value)}
        />
        <button
          type="button"
          className="m3-tool-btn tonal"
          disabled={testAction.busy || !testTo.trim()}
          onClick={() => void testAction.run(sendTest)}
        >
          <Icon name="send" />
          <span>{testAction.busy ? '发送中…' : '发送测试邮件'}</span>
        </button>
        <button
          type="button"
          className="m3-tool-btn primary"
          disabled={saveAction.busy}
          onClick={() => void saveAction.run(save)}
        >
          <Icon name="save" />
          <span>{saveAction.busy ? '保存中…' : '保存发信配置'}</span>
        </button>
      </div>

      <ErrorText text={saveAction.error || testAction.error} />
      {testResult && (
        <div className="d-mail-test-result" role="status">
          <Icon name="check_circle" />
          <span>{testResult}</span>
        </div>
      )}
    </section>
  )
}
