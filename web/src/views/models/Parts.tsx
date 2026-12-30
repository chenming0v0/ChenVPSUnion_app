import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Icon } from '../../components/md'
import type { Model } from './catalog'

const icons: Record<string, string> = { anthropic: 'flare', deepseek: 'water', openai: 'hub', gemini: 'auto_awesome', local: 'memory', gateway: 'deployed_code' }
export function Brand({ brand, name }: { brand: string; name: string }) {
  return <span className={`ai-brand-ico is-${brand}`}>{icons[brand] ? <Icon name={icons[brand]} /> : name[0]}</span>
}
export function Summary({ model, showName }: { model: Model; showName?: boolean }) {
  const has = (cap: string) => model.caps.includes(cap)
  return <>
    <Brand brand={model.brand} name={model.id} />
    <div className="m-prov-model-main"><div className="m-prov-model-id mono">{(showName && model.name) || model.id}</div>
      <div className="m-ai-caps"><span className="m-ai-cap is-chat">{model.type || '聊天'}</span>
        <span className="m-ai-cap is-io">T {has('vision') && <Icon name="image" />} &gt; T</span>
        {has('tools') && <span className="m-ai-cap is-tool"><Icon name="build" /></span>}
        {has('reasoning') && <span className="m-ai-cap is-reason"><Icon name="psychology" /></span>}
      </div>
    </div>
  </>
}
export function Action({ label, icon, run, cls }: { label: string; icon: string; run: () => void; cls: string }) {
  return <button type="button" className={cls} title={label} aria-label={label} onClick={run}><Icon name={icon} /></button>
}
export function Switch({ label, value, change }: { label: string; value: boolean; change: () => void }) {
  return <md-switch aria-label={label} selected={value} onChange={change} />
}
export function Sheet({ title, cls = '', close, children }: { title: string; cls?: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  const [closing, setClosing] = useState(false)
  const timer = useRef<number | undefined>(undefined)
  const closeRef = useRef(close)
  closeRef.current = close
  useLayoutEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    dialog.focus({ preventScroll: true })
    return () => {
      window.clearTimeout(timer.current)
      dialog.close()
    }
  }, [])
  function dismiss() {
    if (closing) return
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setClosing(true)
      timer.current = window.setTimeout(() => closeRef.current(), 190)
      return
    }
    closeRef.current()
  }
  return createPortal(<dialog ref={ref} className={`model-dialog${closing ? ' is-closing' : ''}`} aria-label={title} onCancel={e => { e.preventDefault(); dismiss() }}>
    <div className={`m-prov-sheet-backdrop ${cls === "m-medit-sheet" ? "m-medit-backdrop" : ""}`} onClick={e => { if (e.target === e.currentTarget) dismiss() }}>
      <div className={`m-prov-sheet ${cls}`}>
        {!cls.includes('m-medit-sheet') && <div className="m-prov-sheet-handle" />}
        {children}
      </div>
    </div>
  </dialog>, document.body)
}
export function useDismiss(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    function outside(event: PointerEvent) { if (!ref.current?.contains(event.target as Node)) close() }
    function key(event: KeyboardEvent) {
      if (event.key === 'Escape') { event.preventDefault(); close() }
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', key, true)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', key, true)
    }
  }, [open, close])
  return ref
}
export function SessionInfo() {
  return <p className="model-session">本页使用可编辑的本地预设。配置仅在本次登录的当前页面有效，刷新后重置。尚未接入模型服务。</p>
}
