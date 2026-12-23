import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { message, send } from '../../api/client'
import { useAction } from '../../api/hooks'
import { ErrorText } from '../../components/Common'
import { Button, Field, Icon } from '../../components/md'
import { notify, useProfile } from '../../stores/app'
import './login.css'

interface ScanResponse {
  status: string
  code: string
  device: string
  rawDevice: string
  ip: string
  createdAt: string
  expiresIn: number
  remember: boolean
}

function formatScanTime(iso: string) {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '刚刚'
  return date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })
}

export function QrScanDialog({ onClose }: { onClose: () => void }) {
  const { user, siteTitle } = useProfile()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const [phase, setPhase] = useState<'scan' | 'confirm'>('scan')
  const [torch, setTorch] = useState(false)
  const [manualOpen, setManualOpen] = useState(false)
  const [cameraActive, setCameraActive] = useState(false)
  const [tokenInput, setTokenInput] = useState('')
  const [activeToken, setActiveToken] = useState('')
  const [info, setInfo] = useState<ScanResponse | null>(null)
  const [remember, setRemember] = useState(true)
  const action = useAction()

  useEffect(() => {
    const el = dialogRef.current
    if (!el) return
    el.showModal()
    return () => el.close()
  }, [])

  useEffect(() => {
    if (!cameraActive || phase !== 'scan') return
    let stopped = false
    let stream: MediaStream | undefined
    let frameTimer: number | undefined

    async function runCamera() {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error('当前环境不支持摄像头扫码，请手动输入二维码令牌')
        }
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        })
        if (stopped) {
          stream.getTracks().forEach((t) => t.stop())
          return
        }
        const video = videoRef.current
        if (video) {
          video.srcObject = stream
          await video.play()
        }
        const DetectorCtor = (window as unknown as {
          BarcodeDetector?: new (opts: { formats: string[] }) => {
            detect: (src: HTMLVideoElement) => Promise<Array<{ rawValue?: string }>>
          }
        }).BarcodeDetector
        if (!DetectorCtor) {
          setManualOpen(true)
          action.setError('当前浏览器暂不支持自动识别二维码，请粘贴电脑端二维码令牌')
          return
        }
        const detector = new DetectorCtor({ formats: ['qr_code'] })
        const tick = async () => {
          if (stopped || !videoRef.current) return
          try {
            const hits = await detector.detect(videoRef.current)
            const raw = hits.find((h) => h.rawValue)?.rawValue?.trim()
            if (raw) {
              setCameraActive(false)
              void submitToken(raw)
              return
            }
          } catch {
            /* 忽略单帧识别抖动 */
          }
          if (!stopped) frameTimer = window.setTimeout(() => void tick(), 350)
        }
        frameTimer = window.setTimeout(() => void tick(), 350)
      } catch (err) {
        if (!stopped) {
          setCameraActive(false)
          setManualOpen(true)
          action.setError(message(err))
        }
      }
    }

    void runCamera()
    return () => {
      stopped = true
      if (frameTimer) window.clearTimeout(frameTimer)
      if (stream) stream.getTracks().forEach((t) => t.stop())
    }
  }, [cameraActive, phase])

  async function submitToken(raw: string) {
    const value = raw.trim()
    if (!value) {
      action.setError('请粘贴电脑端登录二维码内容或令牌')
      return
    }
    await action.run(async () => {
      const res = await send<ScanResponse>('/auth/qr/scan', { token: value })
      setActiveToken(value)
      setInfo(res)
      setRemember(res.remember)
      setPhase('confirm')
    })
  }

  async function handleConfirm(approve: boolean) {
    await action.run(async () => {
      await send('/auth/qr/confirm', { token: activeToken, approve, remember })
      onClose()
      if (approve) {
        notify(`已授权电脑端登录 · ${remember ? '默认记住30天' : '仅本次会话有效'}`)
      } else {
        notify('已拒绝此次扫码登录请求')
      }
    })
  }

  function handlePrimaryScanClick() {
    action.setError('')
    const hasDetector =
      typeof navigator !== 'undefined' &&
      !!navigator.mediaDevices?.getUserMedia &&
      'BarcodeDetector' in window
    if (hasDetector && !cameraActive) {
      setCameraActive(true)
    } else {
      setManualOpen(true)
    }
  }

  return createPortal(
    <dialog
      ref={dialogRef}
      aria-label={phase === 'scan' ? '扫描登录' : '确认登录'}
      className="m-scan-dialog"
      onCancel={(event) => {
        event.stopPropagation()
        event.preventDefault()
        if (!action.busy) onClose()
      }}
    >
      <div className="m-scan-shell">
        <header className="m-scan-topbar">
          <md-icon-button
            type="button"
            aria-label="关闭"
            data-action="m-scan-close"
            disabled={action.busy}
            onClick={onClose}
          >
            <Icon name={phase === 'scan' ? 'arrow_back' : 'close'} />
          </md-icon-button>
          <span className="m-scan-topbar-title">{phase === 'scan' ? '扫描登录' : '确认登录'}</span>
          {phase === 'scan' ? (
            <md-icon-button
              type="button"
              aria-label="手电筒"
              data-action="m-scan-toggle-torch"
              onClick={() => setTorch((v) => !v)}
            >
              <Icon name={torch ? 'flashlight_on' : 'flashlight_off'} />
            </md-icon-button>
          ) : (
            <span style={{ width: 40 }} />
          )}
        </header>

        {phase === 'scan' ? (
          <div className="m-scan-body">
            <div className={`m-scan-viewfinder ${torch ? 'torch-on' : ''}`}>
              {cameraActive && <video ref={videoRef} className="m-scan-video" playsInline muted />}
              <span className="m-scan-corner tl" />
              <span className="m-scan-corner tr" />
              <span className="m-scan-corner bl" />
              <span className="m-scan-corner br" />
              <span className="m-scan-laser" />
              {!cameraActive && (
                <md-icon className="m-scan-ghost-qr" aria-hidden="true">
                  qr_code_2
                </md-icon>
              )}
            </div>

            <p className="m-scan-hint">
              将电脑端「辰林APP扫码登录」二维码放入框内
              <br />
              即可一键授权登录，支持默认记住30天
            </p>

            {!manualOpen ? (
              <Button icon="qr_code_scanner" disabled={action.busy} onClick={handlePrimaryScanClick}>
                {cameraActive ? '改为输入令牌' : '识别登录二维码'}
              </Button>
            ) : (
              <form
                className="m-scan-manual"
                onSubmit={(e) => {
                  e.preventDefault()
                  void submitToken(tokenInput)
                }}
              >
                <Field
                  label="扫码内容 / 登录令牌"
                  placeholder="粘贴 cvu-qr:... 或令牌"
                  value={tokenInput}
                  onValue={setTokenInput}
                  autoFocus
                  required
                />
                <ErrorText text={action.error} />
                <Button variant="primary" disabled={action.busy} onClick={() => void submitToken(tokenInput)}>
                  {action.busy ? '正在核验…' : '验证二维码'}
                </Button>
              </form>
            )}
            {!manualOpen && <ErrorText text={action.error} />}
          </div>
        ) : (
          <div className="m-scan-body is-confirm">
            <div className="m-scan-confirm-card">
              <div className="m-scan-confirm-ico">
                <Icon name="computer" />
              </div>
              <h2 className="m-scan-confirm-title">确认登录电脑端控制台？</h2>
              <p className="m-scan-confirm-sub">
                使用账号 <strong>{user.name}</strong> 授权「{siteTitle || '辰林统一服务器管理'}」
              </p>

              <div className="cvu-init-kv-list">
                <div className="cvu-init-kv">
                  <span>请求设备</span>
                  <strong>{info?.device || '桌面设备'}</strong>
                </div>
                <div className="cvu-init-kv">
                  <span>节点地址</span>
                  <strong className="mono">{info?.ip || '当前连接'}</strong>
                </div>
                <div className="cvu-init-kv">
                  <span>会话令牌</span>
                  <strong className="mono">{info?.code || '------'}</strong>
                </div>
                <div className="cvu-init-kv">
                  <span>请求时间</span>
                  <strong className="mono">{info?.createdAt ? formatScanTime(info.createdAt) : '刚刚'}</strong>
                </div>
              </div>

              <div className="m-scan-warn-box">
                <Icon name="gpp_maybe" />
                <span>如非您本人发起扫码，请立即点击下方「拒绝」。</span>
              </div>

              <div className="bt-auth-remember-row" style={{ width: '100%' }}>
                <label className="bt-auth-remember-label">
                  <md-checkbox checked={remember} onChange={() => setRemember((v) => !v)} />
                  <span>默认记住30天</span>
                </label>
                <span className="bt-auth-remember-hint">{remember ? '30 天内免重登' : '仅本次会话有效'}</span>
              </div>

              <ErrorText text={action.error} />

              <div className="m-scan-confirm-actions">
                <Button variant="primary" disabled={action.busy} onClick={() => void handleConfirm(true)}>
                  {action.busy ? '正在授权…' : '确认登录'}
                </Button>
                <Button variant="text" disabled={action.busy} onClick={() => void handleConfirm(false)}>
                  拒绝此次登录
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>
    </dialog>,
    document.body,
  )
}
