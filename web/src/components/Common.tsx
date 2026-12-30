import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useAction } from '../api/hooks'
import { Button, Icon, IconButton, Spinner, Submit } from './md'

export function Panel({
  title,
  children,
  onClose,
  kind = 'drawer',
  heading,
  back,
  mobileBackIcon,
  headerAction,
  subtitle,
  icon,
  busy,
  className = '',
}: {
  title: string
  children: ReactNode
  onClose: () => void
  busy?: boolean
  heading?: string
  back?: boolean
  mobileBackIcon?: boolean
  headerAction?: ReactNode
  subtitle?: string
  icon?: string
  kind?: 'drawer' | 'dialog' | 'palette' | 'sheet'
  className?: string
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const [closing, setClosing] = useState(false)
  const closeTimer = useRef<number | undefined>(undefined)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    dialog.querySelector<HTMLElement>('[data-focus]')?.focus()
    return () => {
      window.clearTimeout(closeTimer.current)
      dialog.close()
    }
  }, [])

  function requestClose() {
    if (busy || closing) return
    if (kind === 'drawer' && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setClosing(true)
      closeTimer.current = window.setTimeout(() => onCloseRef.current(), 210)
      return
    }
    onCloseRef.current()
  }

  return createPortal(
    <dialog
      ref={ref}
      aria-label={heading?title:undefined}
      aria-labelledby={heading?undefined:titleId}
      className={`panel ${kind} ${className}${closing ? ' is-closing' : ''}`}
      onCancel={(event) => {
        event.stopPropagation()
        event.preventDefault()
        requestClose()
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) requestClose()
        event.stopPropagation()
      }}
    >
      <section className="panel-inner">
        <header className="panel-head">
          {back && <IconButton icon="arrow_back" label="返回" disabled={busy || closing} onClick={requestClose} />}
          {icon&&<div className="d-create-head-ico"><Icon name={icon}/></div>}
          <div className="grow"><h2 className="d-create-head-title" id={titleId}>{heading||title}</h2>{subtitle&&<p className="d-create-head-sub">{subtitle}</p>}</div>
          {headerAction}
          {!back && <IconButton icon={mobileBackIcon ? 'arrow_back' : 'close'} label="关闭" disabled={busy || closing} onClick={requestClose} />}
        </header>
        {children}
      </section>
    </dialog>,
    document.body,
  )
}

export function Confirm({
  title,
  children,
  onClose,
  confirm,
  onConfirm,
  danger = true,
}: {
  title: string
  children: ReactNode
  onClose: () => void
  confirm: string
  onConfirm: () => Promise<void>
  danger?: boolean
}) {
  const action = useAction()
  return (
    <Panel title={title} onClose={onClose} kind="dialog" busy={action.busy}>
      <form
        className="panel-form"
        onSubmit={(event) => {
          event.preventDefault()
          void action.run(onConfirm)
        }}
      >
        <div className="panel-body stack">
          {children}
          <ErrorText text={action.error} />
        </div>
        <footer className="actions">
          <Button variant="text" disabled={action.busy} onClick={onClose}>
            取消
          </Button>
          <Submit busy={action.busy} danger={danger}>
            {confirm}
          </Submit>
        </footer>
      </form>
    </Panel>
  )
}

export function ErrorText({ text, retry }: { text?: string; retry?: () => void }) {
  if (!text) return null
  return (
    <div className="error-text" role="alert">
      <Icon name="error" />
      <span>{text}</span>
      {retry && (
        <Button variant="text" onClick={retry}>
          重试
        </Button>
      )}
    </div>
  )
}
export function Loading({ label = '加载中' }: { label?: string }) {
  return (
    <div role="status" className="loading">
      <Spinner />
      {label}
    </div>
  )
}
export function Empty({ icon = 'inbox', title, children }: { icon?: string; title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <Icon name={icon} />
      <h3>{title}</h3>
      {children}
    </div>
  )
}
export function AsyncState({
  value,
}: {
  value: { error?: string; loading: boolean; data?: unknown; reload: () => void }
}) {
  if (value.error) return <ErrorText text={value.error} retry={value.reload} />
  if (value.loading && !value.data) return <Loading />
  return null
}
export function PageTitle({
  title,
  subtitle,
  children,
  back,
}: {
  title: string
  subtitle?: ReactNode
  children?: ReactNode
  back?: () => void
}) {
  return (
    <header className="page-title">
      <div className="inline">
        {back && <IconButton icon="arrow_back" label="返回" onClick={back} />}
        <div>
          <h1>{title}</h1>
          {subtitle && <p className="muted">{subtitle}</p>}
        </div>
      </div>
      {children && <div className="row">{children}</div>}
    </header>
  )
}
export function Copy({ value, label = '复制' }: { value: string; label?: string }) {
  const [state, set] = useState<'ready' | 'copied' | 'failed'>('ready')
  useEffect(() => {
    if (state === 'ready') return
    const timer = setTimeout(() => set('ready'), 2400)
    return () => clearTimeout(timer)
  }, [state])
  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      set('copied')
    } catch {
      set('failed')
    }
  }
  return (
    <span className="copy">
      <IconButton icon={state === 'copied' ? 'check' : 'content_copy'} label={label} onClick={copy} />
      {state !== 'ready' && <span role="status">{state === 'copied' ? '已复制' : '请手动复制'}</span>}
    </span>
  )
}
export function Secret({ value, label }: { value: string; label: string }) {
  return (
    <div className="secret">
      <pre>{value}</pre>
      <Copy value={value} label={label} />
    </div>
  )
}
export function Avatar({ name }: { name: string }) {
  return (
    <span className="avatar" aria-hidden="true">
      {Array.from(name.trim())[0]?.toUpperCase()}
    </span>
  )
}
export function Tag({
  active,
  onClick,
  children,
  ...rest
}: {
  active: boolean
  onClick: () => void
  children: ReactNode
  disabled?: boolean
}) {
  return (
    <button type="button" className="tag" aria-pressed={active} onClick={onClick} {...rest}>
      {children}
    </button>
  )
}
