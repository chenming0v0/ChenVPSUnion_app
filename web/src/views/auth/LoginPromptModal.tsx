import { useCallback, useEffect, useState } from 'react'
import { request, send } from '../../api/client'
import { useAction } from '../../api/hooks'
import type { PendingPrompt } from '../../api/types'
import { ErrorText, Panel } from '../../components/Common'
import { time } from '../../components/format'
import { Button, Icon } from '../../components/md'
import { android, offline } from '../../platform/native'
import { notify, useApp, useProfile } from '../../stores/app'

export function LoginPromptModal() {
  const { user } = useProfile()
  const promptRevision = useApp((s) => s.promptRevision)
  const [prompts, setPrompts] = useState<PendingPrompt[]>([])
  const [step, setStep] = useState<'confirm' | 'pick'>('confirm')
  const action = useAction()

  const loadPrompts = useCallback(async () => {
    try {
      const list = await request<PendingPrompt[]>('/auth/2fa/prompts')
      setPrompts(Array.isArray(list) ? list : [])
    } catch {
      /* ignore background fetch errors */
    }
  }, [])

  useEffect(() => {
    void loadPrompts()
    const onVisible = () => {
      if (!document.hidden) void loadPrompts()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [promptRevision, loadPrompts])

  const active = prompts[0]
  useEffect(() => {
    setStep('confirm')
  }, [active?.id])

  if (!active) return null

  async function respond(approve: boolean, number = 0) {
    let biometricVerified = false
    if (approve && android) {
      await offline.confirmBiometric({
        title: '确认登录请求',
        subtitle: `批准「${active.device}」登录您的账号`,
      })
      biometricVerified = true
    }
    await send('/auth/2fa/prompt/respond', {
      challengeId: active.id,
      approve,
      number,
      biometricVerified,
    })
    notify(approve ? '已批准该设备登录' : '已拒绝该登录请求')
    setPrompts((prev) => prev.filter((item) => item.id !== active.id))
    setStep('confirm')
  }

  return (
    <Panel
      kind="dialog"
      title="是否正在尝试登录？"
      busy={action.busy}
      onClose={() => void action.run(() => respond(false))}
    >
      <div className="panel-body stack g2fa-prompt-modal">
        <div className="g2fa-prompt-modal-sub">
          检测到另一台设备正在登录 <strong>{user.email}</strong>
        </div>
        {active.riskLevel !== 'low' && (
          <div className={`g2fa-risk-banner ${active.riskLevel === 'high' ? 'is-high' : 'is-medium'}`}>
            <Icon name={active.riskLevel === 'high' ? 'gpp_maybe' : 'shield'} />
            <span>风险提示：{active.riskReasons.join('、') || '新环境登录'}</span>
          </div>
        )}
        <div className="cvu-init-kv-list" style={{ width: '100%' }}>
          <div className="cvu-init-kv"><span>请求设备</span><strong>{active.device}</strong></div>
          <div className="cvu-init-kv"><span>来源 IP</span><strong className="mono">{active.ip}</strong></div>
          <div className="cvu-init-kv"><span>请求时间</span><strong className="mono">{time(active.createdAt)}</strong></div>
        </div>
        {step === 'pick' ? (
          <>
            <p className="muted">请点按与登录页面上显示一致的数字{android ? '（点击后将验证本机生物指纹）' : ''}：</p>
            <div className="g2fa-choice-row">
              {active.choices.map((n) => (
                <button
                  key={n}
                  type="button"
                  disabled={action.busy}
                  className="g2fa-choice-btn"
                  onClick={() => void action.run(() => respond(true, n))}
                >
                  {n}
                </button>
              ))}
            </div>
          </>
        ) : null}
        <ErrorText text={action.error} />
      </div>
      <footer className="actions">
        <Button
          variant="outline"
          disabled={action.busy}
          onClick={() => void action.run(() => respond(false))}
        >
          不，不是我
        </Button>
        {step === 'confirm' && (
          <Button variant="primary" disabled={action.busy} onClick={() => setStep('pick')}>
            是，是我本人
          </Button>
        )}
      </footer>
    </Panel>
  )
}
