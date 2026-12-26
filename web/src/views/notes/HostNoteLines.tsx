import { useState } from 'react'
import { Copy } from '../../components/Common'
import { Button, Icon, IconButton } from '../../components/md'

interface NoteField {
  label: string
  value: string
  icon: string
}

// 只识别约定的字段名，避免把正文中冒号前的敏感内容当作标题公开。
function parseLine(line: string, index: number): NoteField[] {
  const field = line.match(/^(SSH (?:root|账号|密码)|Root 密码|PVE 后台|PVE 管理员口令|MySQL root|用户名|密码|登录密码|管理后台|注意事项|注意|提醒)\s*[:：] ?(.+)$/i)
  if (!field) return [{ label: `第 ${index + 1} 行`, value: line, icon: 'lock' }]
  const [, label, value] = field
  if (/^SSH root$/i.test(label)) {
    const separator = value.indexOf(' / ')
    if (separator > 0 && separator + 3 < value.length) {
      return [
        { label: 'SSH 账号', value: value.slice(0, separator), icon: 'terminal' },
        { label: 'Root 密码', value: value.slice(separator + 3), icon: 'password' },
      ]
    }
  }
  if (/后台$/.test(label)) {
    const parts = value.match(/^(https?:\/\/\S+) \((.+)\)$/i)
    if (parts) return [
      { label, value: parts[1], icon: 'language' },
      { label: /^PVE /i.test(label) ? 'PVE 管理员口令' : '后台凭据', value: parts[2], icon: 'password' },
    ]
    return [{ label, value, icon: 'language' }]
  }
  const icon = /^(注意|提醒)/.test(label) ? 'info' : /账号|用户名/.test(label) ? 'terminal' : 'password'
  return [{ label, value, icon }]
}

export function HostNoteLines({ content, onExpand }: { content: string; onExpand: () => void }) {
  const [visible, reveal] = useState<number>()
  const limit = 5
  const lines = content.split(/\r?\n/, limit + 1)
  const fields = lines.slice(0, limit).flatMap((line, index) => line.trim() ? parseLine(line, index) : [])
  return (
    <div className="nc-fields-list">
      {fields.map(({ label, value, icon }, index) => {
        const shown = visible === index
        return (
          <div className={`nc-field-row${icon === 'info' ? ' nc-notice-box' : ''}`} key={index}>
            <span className="nc-field-ico"><Icon name={icon} /></span>
            <div className="nc-field-main">
              <div className="nc-field-k">{label}</div>
              <div className={`nc-field-v mono${shown ? '' : ' is-masked'}`}>{shown ? value : '••••••••••'}</div>
            </div>
            <div className="nc-field-acts">
              <IconButton icon={shown ? 'visibility_off' : 'visibility'} label={`${shown ? '隐藏' : '显示'}${label}`}
                aria-pressed={shown} onClick={() => reveal(shown ? undefined : index)} />
              <Copy value={value} label={`复制${label}`} />
            </div>
          </div>
        )
      })}
      {lines.length > limit && <Button variant="text" onClick={onExpand}>展开完整备忘</Button>}
    </div>
  )
}
