import { useState } from 'react'
import { send } from '../../api/client'
import { useAction } from '../../api/hooks'
import type { Profile } from '../../api/types'
import { ErrorText, Panel } from '../../components/Common'
import { Button, Field, Password, Select, Submit } from '../../components/md'
import { notify, replaceProfile, useApp, useProfile } from '../../stores/app'
import { languages, zones } from './accountTime'

const fields = {
  avatar: '头像', name: '姓名', email: '邮箱', phone: '电话', backupEmail: '辅助邮箱',
  timezone: '审计日志时区', language: '语言', password: '密码',
}
export type PersonalField = keyof typeof fields

async function prepareAvatar(file: File) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) {
    throw new Error('请选择 5 MB 以内的 JPEG、PNG 或 WebP 图片')
  }
  const image = await createImageBitmap(file)
  try {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 160
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('当前浏览器无法处理图片')
    const side = Math.min(image.width, image.height)
    ctx.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, 160, 160)
    return canvas.toDataURL('image/jpeg', 0.84)
  } finally {
    image.close()
  }
}

export function MobileProfileEdit({ field, close }: { field: PersonalField; close: () => void }) {
  const { user } = useProfile()
  const action = useAction()
  const [password, setPassword] = useState('')
  const [repeat, setRepeat] = useState('')
  const [code, setCode] = useState('')
  const [value, setValue] = useState(field === 'password' ? '' : user[field] || '')
  const sensitive = field === 'password' || field === 'email'
  async function save() {
    if (field === 'password' && value !== repeat) throw new Error('两次输入的新密码不一致')
    const patch = field === 'password' ? { newPassword: value } : { [field]: value.trim() }
    const updated = await send<Profile>('/me', {
      ...patch, ...(sensitive ? { password, ...(user.twoFactorEnabled ? { code: code.trim() } : {}) } : {}),
    }, 'PATCH')
    if (useApp.getState().profile?.user.id !== updated.user.id) return
    replaceProfile(updated)
    useApp.setState(state => ({
      revision: state.revision + 1,
      accounts: updated.user.email === user.email ? state.accounts : state.accounts.filter(email => email !== user.email),
    }))
    notify(`${fields[field]}已更新`)
    close()
  }
  return <Panel kind="dialog" title={`修改${fields[field]}`} onClose={close} busy={action.busy}>
    <form className="panel-form" onSubmit={event => { event.preventDefault(); void action.run(save) }}>
      <div className="panel-body stack">
        {sensitive && <p>保存后其他设备将退出登录，当前设备保持登录。</p>}
        {sensitive && <Password data-focus="" label="当前密码" autoComplete="current-password" required value={password} onValue={setPassword} />}
        {field === 'password' ? <>
          <Password label="新密码" hint="至少 12 个字符，且不同于当前密码" autoComplete="new-password" required value={value} onValue={setValue} />
          <Password label="确认新密码" autoComplete="new-password" required value={repeat} onValue={setRepeat} />
        </> : field === 'avatar' ? <>
          {value && <img width={96} height={96} alt="头像预览" src={value} />}
          <Field label="选择头像" data-focus="" type="file" disabled={action.busy} accept="image/jpeg,image/png,image/webp" onChange={event => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (file) void action.run(async () => setValue(await prepareAvatar(file)))
          }} />
          {value && <Button onClick={() => setValue('')} disabled={action.busy}>恢复默认头像</Button>}
        </> : field === 'timezone' || field === 'language' ? <>
          <Select data-focus="" required label={fields[field]} value={value} onValue={setValue}>
            <option value="" disabled>请选择</option>
            {(field === 'timezone' ? zones : Object.keys(languages)).map(item => <option key={item} value={item}>{languages[item] || item}</option>)}
          </Select>
          <p>用于账号活动和设备记录的日期时间格式，不改变界面文案。</p>
        </> : <>
          <Field data-focus={sensitive ? undefined : ''} label={fields[field]} type={field === 'name' ? 'text' : field === 'phone' ? 'tel' : 'email'} required={field === 'name' || field === 'email'} value={value} onValue={setValue} />
          {field === 'phone' && <p>仅保存为联系电话，不用于短信验证码。留空可移除。</p>}
          {field === 'backupEmail' && <p>可用于接收两步验证邮箱验证码及异常登录安全提醒。留空可移除。</p>}
        </>}
        {sensitive && user.twoFactorEnabled && <Field label="动态验证码或备用码" autoComplete="one-time-code" required value={code} onValue={setCode} />}
        <ErrorText text={action.error} />
      </div>
      <footer className="actions">
        <Button variant="text" onClick={close} disabled={action.busy}>取消</Button>
        <Submit busy={action.busy} disabled={field !== 'password' && value.trim() === (user[field] || '')}>保存</Submit>
      </footer>
    </form>
  </Panel>
}
