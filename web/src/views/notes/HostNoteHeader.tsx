import { useState } from 'react'
import { Panel } from '../../components/Common'
import { Button, Icon } from '../../components/md'
import { navigate } from '../../stores/app'
import { useModels } from '../models/ModelContext'
import './host-notes.css'

interface Props {
  name: string
  count: number
  desktop: boolean
  create?: () => void
}

export function HostNoteHeader({ name, count, desktop, create }: Props) {
  const { providers, routes } = useModels()
  const [open, show] = useState(false)
  const role = routes[0]
  const usable = providers.filter(p => p.enabled && p.models.some(m => m.enabled))
  const provider = usable.find(p => p.id === role.provider) ?? usable[0]
  const model = provider?.models.find(m => m.id === role.model && m.enabled) ?? provider?.models.find(m => m.enabled)
  const settings = () => desktop ? navigate('settings', { settingsTab: 'ai-routing' }) : navigate('models')
  const assignment = (
    <span>整理分工：<strong>{provider?.name || '未选择提供商'}</strong> · <code className="mono">{model?.id || '未选择模型'}</code></span>
  )
  const actions = create && (
    <div className={desktop ? 'sd-card-acts' : 'm-sd-card-acts'}>
      <button type="button" className={desktop ? 'm3-tool-btn sm ai-spark' : 'm-sd-mini-btn ai-spark'} onClick={() => show(true)}>
        <Icon name="auto_awesome" /><span>AI 整理</span>
      </button>
      <button type="button" aria-label="写备忘" className={desktop ? 'm3-tool-btn sm tonal' : 'm-sd-mini-btn'} onClick={create}>
        <Icon name="add" /><span>{desktop ? '新增' : '写备忘'}</span>
      </button>
    </div>
  )
  return <>
    {desktop ? <>
      <div className="sd-card-head sd-notes-head">
        <div className="sd-notes-title-col">
          <div className="sd-card-title-group">
            <md-icon className="sd-card-ico">description</md-icon>
            <h3 className="sd-card-title">本机备忘录 / 密码本</h3>
            <span className="sd-count-badge mono">{count}</span>
          </div>
          <div className="sd-card-sub">仅属于「{name}」的 SSH 密钥、Root 密码与注意事项</div>
        </div>
        {actions}
      </div>
      <div className="sd-ai-model-strip">
        <span className="sd-ai-strip-left"><Icon name="auto_awesome" />{assignment}</span>
        <button className="sd-ai-strip-link" type="button" onClick={settings}>模型分工</button>
      </div>
    </> : <div className="m-sd-card-head">
      <h3 className="m-sd-card-title">本机备忘录 <span className="mono m-sd-cnt">({count})</span></h3>
      {actions}
    </div>}
    {open && <Panel title="AI 整理" onClose={() => show(false)}>
      <div className="panel-body stack">
        {assignment}
        <p>当前仅支持配置模型，尚未连接整理服务。你可以先手动记录备忘。</p>
        <div className="actions">
          <Button variant="text" onClick={settings}>{desktop ? '模型分工' : '默认模型'}</Button>
          {create && <Button onClick={() => { show(false); create() }}>手动记录</Button>}
        </div>
      </div>
    </Panel>}
  </>
}
