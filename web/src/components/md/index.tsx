import '@material/web/button/filled-button.js'
import '@material/web/button/filled-tonal-button.js'
import '@material/web/button/outlined-button.js'
import '@material/web/button/text-button.js'
import '@material/web/icon/icon.js'
import '@material/web/checkbox/checkbox.js'
import '@material/web/elevation/elevation.js'
import '@material/web/fab/fab.js'
import '@material/web/iconbutton/icon-button.js'
import '@material/web/progress/circular-progress.js'
import '@material/web/progress/linear-progress.js'
import '@material/web/ripple/ripple.js'
import '@material/web/switch/switch.js'
import {
  useState,
  type HTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
} from 'react'

type ElementProps = HTMLAttributes<HTMLElement>
type MaterialButton = ElementProps & { type: 'button'; disabled?: boolean }
declare module 'react' {
  namespace JSX {
    interface IntrinsicElements {
      'md-icon': ElementProps
      'md-linear-progress':ElementProps & {value?:number;indeterminate?:boolean}
      'md-elevation': ElementProps
      'md-checkbox': ElementProps & { checked: boolean; indeterminate?: boolean }
      'md-icon-button': MaterialButton
      'md-fab': ElementProps & { variant: 'primary' }
      'md-ripple': ElementProps
      'md-circular-progress': ElementProps & { indeterminate: boolean }
      'md-filled-button': MaterialButton
      'md-filled-tonal-button': MaterialButton
      'md-outlined-button': MaterialButton
      'md-text-button': MaterialButton
      'md-switch': ElementProps & { selected: boolean; disabled?: boolean }
    }
  }
}

export function Icon({ name, slot }: { name: string; slot?: string }) {
  return (
    <md-icon aria-hidden="true" slot={slot}>
      {name}
    </md-icon>
  )
}
export function Ripple() {
  return <md-ripple />
}
export function Spinner() {
  return <md-circular-progress indeterminate aria-label="加载中" />
}

const styles = {
  primary: 'md-filled-button',
  tonal: 'md-filled-tonal-button',
  outline: 'md-outlined-button',
  text: 'md-text-button',
  danger: 'md-filled-button',
} as const
interface ButtonProps {
  children: ReactNode
  icon?: string
  variant?: keyof typeof styles
  onClick?: () => void
  disabled?: boolean
  className?: string
  title?: string
}
export function Button({ children, icon, variant = 'tonal', className = '', ...props }: ButtonProps) {
  const Tag = styles[variant]
  return (
    <Tag type="button" className={`${className} ${variant}`} {...props}>
      {icon && <Icon slot="icon" name={icon} />}
      {children}
    </Tag>
  )
}

// 保留原生提交按钮，输入框按回车与浏览器的表单校验都走同一入口。
export function Submit({
  children,
  busy = false,
  disabled,
  danger = false,
}: {
  children: ReactNode
  busy?: boolean
  disabled?: boolean
  danger?: boolean
}) {
  return (
    <button type="submit" className={`submit ${danger ? 'danger' : ''}`} disabled={disabled || busy}>
      {busy && <Spinner />}
      {children}
      <Ripple />
    </button>
  )
}
export function IconButton({
  icon,
  label,
  ...props
}: { icon: string; label: string } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      {...props}
      className={`icon-button ${props.className ?? ''}`}
    >
      <Icon name={icon} />
      <Ripple />
    </button>
  )
}

type FieldProps = {
  label: string
  hint?: string
  onValue?: (value: string) => void
} & InputHTMLAttributes<HTMLInputElement>
export function Field({ label, hint, onValue, ...props }: FieldProps) {
  return (
    <label className="field">
      <span>{label}</span>
      <input {...props} onChange={onValue ? (event) => onValue(event.target.value) : props.onChange} />
      {hint && <small>{hint}</small>}
    </label>
  )
}
export function Password({ label = '密码', ...props }: Omit<FieldProps, 'label'> & { label?: string }) {
  const [visible, show] = useState(false)
  return (
    <div className="password-field">
      <Field label={label} {...props} type={visible ? 'text' : 'password'} />
      <IconButton
        label={visible ? '隐藏密码' : '显示密码'}
        icon={visible ? 'visibility_off' : 'visibility'}
        onClick={() => show(!visible)}
      />
    </div>
  )
}
export function Select({
  label,
  onValue,
  children,
  ...props
}: {
  label: string
  onValue?: (value: string) => void
} & SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <label className="field">
      <span>{label}</span>
      <select {...props} onChange={onValue ? (event) => onValue(event.target.value) : props.onChange}>
        {children}
      </select>
    </label>
  )
}
export function Toggle({
  label,
  checked,
  onChange,
  disabled,
}: {
  label: string
  checked: boolean
  onChange: (checked: boolean) => void
  disabled?: boolean
}) {
  return (
    <label className="toggle">
      <span>{label}</span>
      <md-switch
        aria-label={label}
        selected={checked}
        disabled={disabled}
        onChange={(event) => onChange((event.currentTarget as HTMLElement & { selected: boolean }).selected)}
      />
    </label>
  )
}
