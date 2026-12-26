import { useState } from 'react'
import { Icon } from '../../components/md'
import { Action, Sheet, Switch } from './Parts'
import type { Model, Override, Pair, Provider } from './catalog'

export function Pairs({ items, change, body }: { items: Pair[]; change: (items: Pair[]) => void; body?: boolean }) {
  const title = body ? '自定义 Body' : '自定义 Headers'
  return <div className="m-medit-kv-section"><div className="m-prov-adv-head"><div className="m-prov-adv-title">{title}</div>
    <Action label={`添加${title}`} cls="m-prov-adv-add-btn" icon="add" run={() => change([...items, { key: '', value: '' }])} /></div>
    <div className="m-prov-adv-list">{items.map((item, index) => <div key={index} className="tf-card m-prov-header-card"><div className="m-prov-header-row">
      {(['key', 'value'] as const).map(field => <input key={field} className="tf-input mono" value={item[field]} autoComplete="off" spellCheck={false}
        placeholder={field === 'key' ? body ? 'Body Key' : 'Header Key' : body ? 'JSON Value' : 'Header Value'}
        onChange={e => change(items.map((entry, i) => i === index ? { ...entry, [field]: e.target.value } : entry))} />)}
      <Action label="移除" cls="m-prov-header-del" icon="close" run={() => change(items.filter((_, i) => i !== index))} />
    </div></div>)}</div>
  </div>
}
function toggle(items: string[], value: string) {
  return items.includes(value) ? items.filter(item => item !== value) : [...items, value]
}
const protocols = [
  { name: 'OpenAI', path: '/chat/completions', options: ['Response API', '回传历史思考过程'] },
  { name: 'Google', path: '/models/{model}:streamGenerateContent', options: ['Vertex AI', 'Interactions API (Beta)'] },
  { name: 'Claude', path: '/messages', options: ['提示缓存 (cache_control)'] },
]
function OverrideForm({ provider, value, save, close }: { provider: Provider; value?: Override; save: (o: Override) => void; close: () => void }) {
  const protocol = protocols[provider.format.startsWith('Google') ? 1 : provider.format.startsWith('Anthropic') ? 2 : 0]
  const [draft, update] = useState<Override>(value || { name: provider.name, enabled: true, baseUrl: provider.baseUrl, key: '', format: protocol.name, path: protocol.path })
  const [visible, reveal] = useState(false)
  const current = protocols.find(t => t.name === draft.format) || protocol
  const flags = draft.options || []
  const fields = [['name', '名称'], ['key', 'API Key'], ['baseUrl', 'API Base Url'], ['path', 'API 路径']] as const
  return <Sheet title="配置提供商重写" close={close} cls="m-ovr-sheet"><div className="m-ovr-title">配置提供商重写</div>
    <div className="m-ovr-scroll"><div className="m-ovr-seg-group"><div className="m-ovr-type-card"><div className="m-ovr-type-seg">
      {protocols.map(t => <button className={`m-ovr-type-btn ${t === current ? 'active' : ''}`} key={t.name} onClick={() => update({ ...draft, format: t.name, path: t.path, options: [] })}>{t.name}</button>)}
    </div></div><div className="m-ovr-switch-card"><span className="m-ovr-switch-lbl">是否启用</span><Switch label="是否启用" value={draft.enabled} change={() => update({ ...draft, enabled: !draft.enabled })} /></div></div>
    <div className="m-ovr-seg-group">{fields.map(([field, label]) => <div key={field} className="m-ovr-field-card"><div className="m-ovr-field-lbl">{label}</div>
      <div className={`m-ovr-input-box ${field === 'key' ? 'is-key' : ''}`}><input aria-label={label} type={field === 'key' && !visible ? 'password' : 'text'} autoComplete="off" className="m-ovr-input mono" value={draft[field] || ''} onChange={e => update({ ...draft, [field]: e.target.value })} />
        {field === 'key' && <Action label="显隐密钥" cls="m-ovr-inline-btn" icon={visible ? 'visibility_off' : 'visibility'} run={() => reveal(!visible)} />}
        {field === 'baseUrl' && <Action label="重置默认路径" cls="m-ovr-inline-btn" icon="restart_alt" run={() => update({ ...draft, baseUrl: provider.baseUrl, path: current.path })} />}
      </div></div>)}</div>
    <div className={`m-ovr-seg-group ${current.options.length === 1 ? 'is-single' : ''}`}>{current.options.map(name => <div key={name} className="m-ovr-switch-card"><span className="m-ovr-switch-lbl">{name}</span>
      <Switch label={name} value={flags.includes(name)} change={() => update({ ...draft, options: toggle(flags, name) })} /></div>)}</div></div>
    <div className="m-medit-foot"><button className="m-medit-cancel-btn" onClick={close}>取消</button><button className="m-medit-save-btn" onClick={() => save(draft)}>保存</button></div>
  </Sheet>
}
export function Editor({ initial, provider, save, close }: { initial: Model; provider: Provider; save: (m: Model) => void; close: () => void }) {
  const [m, set] = useState(initial)
  const [tab, select] = useState(0)
  const [override, show] = useState(false)
  const [error, warn] = useState('')
  const title = initial.id ? '编辑模型' : '添加模型'
  const inputs = m.inputs ?? (m.caps.includes('vision') ? ['文本','图像'] : ['文本'])
  const outputs = m.outputs ?? ['文本']
  const tools = m.tools || []
  const ov = m.override
  function group(label: string, options: string[], selected: string[], change: (v: string) => void) {
    return <div className="m-medit-group"><div className="m-medit-group-lbl">{label}</div><div className={`m-medit-seg cols-${options.length}`}>
      {options.map(name => <button key={name} aria-pressed={selected.includes(name)} className={`m-medit-seg-btn ${selected.includes(name) ? 'active' : ''}`} onClick={() => change(name)}>{selected.includes(name) && <Icon name="check" />}{name}</button>)}</div></div>
  }
  function submit() {
    const id = m.id.trim()
    if (!id) return warn('请输入模型 ID')
    if (!initial.id && provider.models.some(item => item.id === id)) return warn('此模型 ID 已存在')
    if (!inputs.length || !outputs.length) return warn('输入和输出模态各至少选择一项')
    const caps = m.caps.filter(cap => cap !== 'vision')
    if (inputs.includes('图像')) caps.push('vision')
    save({ ...m, id, inputs, outputs, caps })
  }
  return <Sheet title={title} cls="m-medit-sheet" close={close}>
    <div className="m-medit-topbar"><Action label="关闭" cls="m-medit-close" icon="close" run={close} /><div className="m-medit-title">{title}</div><span className="m-medit-spacer" /></div>
    <div className="m-medit-tabs" role="tablist">{['基本设置','高级设置','内置工具'].map((label, i) => <button key={label} role="tab" aria-selected={tab === i} className={`m-medit-tab ${tab === i ? 'active' : ''}`} onClick={() => select(i)}>
      {tab === i && <Icon name={['inventory_2','tune','handyman'][i]} />}<span>{label}</span></button>)}</div>
    <div className="m-medit-scroll" key={tab}>
      {tab === 0 && <div className="m-medit-basic">
        <label className={`m-medit-outlined ${initial.id ? 'is-readonly' : ''}`}><span className="m-medit-outlined-lbl">模型 ID</span><input className="m-medit-outlined-inp mono" readOnly={!!initial.id} value={m.id} placeholder="如：gemini-2.5-flash" onChange={e => set({ ...m, id: e.target.value })} /></label>
        <label className="m-medit-outlined"><span className="m-medit-outlined-lbl">模型名称</span><input className="m-medit-outlined-inp" value={m.name ?? initial.id} placeholder="输入模型显示名称" onChange={e => set({ ...m, name: e.target.value })} /></label>
        {group('模型类型', ['聊天','图像','嵌入'], [m.type || '聊天'], type => set({ ...m, type }))}
        {group('输入模态', ['文本','图像'], inputs, v => set({ ...m, inputs: toggle(inputs, v) }))}
        {group('输出模态', ['文本','图像'], outputs, v => set({ ...m, outputs: toggle(outputs, v) }))}
        {group('能力', ['工具','思考'], [m.caps.includes('tools') ? '工具' : '', m.caps.includes('reasoning') ? '思考' : ''], v => set({ ...m, caps: toggle(m.caps, v === '工具' ? 'tools' : 'reasoning') }))}
      </div>}
      {tab === 1 && <div className="m-medit-adv"><div className="m-medit-section"><div className="m-medit-sec-title">提供商重写</div><div className="m-medit-sec-desc">为此特定模型配置自定义提供商设置。将从父提供商继承通用属性。</div>
        {ov ? <div className="m-medit-ovr-summary"><button className="m-medit-ovr-main" onClick={() => show(true)}><span className="m-medit-ovr-top"><span className="m-medit-ovr-badge">{ov.format}</span><span className="m-medit-ovr-name">{ov.name}</span><span className={`m-prov-pill ${ov.enabled ? 'is-on' : 'is-off'}`}>{ov.enabled ? '启用' : '禁用'}</span></span><span className="m-medit-ovr-url mono">{ov.baseUrl || provider.baseUrl}</span></button><Action label="移除提供商重写" cls="m-prov-header-del" icon="delete_outline" run={() => set({ ...m, override: undefined })} /></div>
          : <button className="m-medit-primary-full" onClick={() => show(true)}><Icon name="add" />添加提供商重写</button>}</div>
        <Pairs items={m.headers || []} change={headers => set({ ...m, headers })} /><Pairs body items={m.body || []} change={body => set({ ...m, body })} />
      </div>}
      {tab === 2 && <div className="m-medit-tools"><div className="m-medit-sec-title is-lg">内置工具</div><div className="m-medit-sec-desc">选择模型支持的内置工具，这些工具直接由 API 内置，无需 APP 提供，当前这个功能仅支持 Gemini 官方 API。</div>
        <div className="m-model-seg-group is-switches m-medit-tools-group">{[['搜索','启用 Google 搜索集成'],['URL 上下文','启用 URL 内容处理'],['图像生成','启用图像生成功能']].map(([name, desc]) => <div key={name} className="m-model-seg-row is-static m-medit-tool-row"><div className="m-medit-tool-copy"><div className="m-medit-tool-title">{name}</div><div className="m-medit-tool-sub">{desc}</div></div><Switch label={name} value={tools.includes(name)} change={() => set({ ...m, tools: toggle(tools, name) })} /></div>)}</div></div>}
    </div>
    {error && <p role="alert">{error}</p>}
    <div className="m-medit-foot"><button className="m-medit-cancel-btn" onClick={close}>取消</button><button className="m-medit-save-btn" onClick={submit}>确认</button></div>
    {override && <OverrideForm provider={provider} value={ov} close={() => show(false)} save={value => { set({ ...m, override: value }); show(false) }} />}
  </Sheet>
}
