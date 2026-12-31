import { useState } from 'react'
import { Icon } from '../../components/md'
import { Confirm } from '../../components/Common'
import { formats, formatLabel, newModel, newProvider, type Model, type Provider } from './catalog'
import { useModels } from './ModelContext'
import { Action, Brand, Sheet, Summary, Switch, useDismiss } from './Parts'
import { Editor, Pairs } from './Editor'

function Format({ provider, change, mobile }: { provider: Provider; change: (format: string) => void; mobile: boolean }) {
  const [open, show] = useState(false)
  const ref = useDismiss(open && !mobile, () => show(false))
  const options = formats.map(([name]) => {
    const active = provider.format === name
    return <button key={name} type="button" role="option" aria-selected={active} className={`${mobile ? 'm-prov-format-opt' : 'ai-format-opt'} ${active ? 'active' : ''}`}
      onClick={() => { change(name); show(false) }}><span>{formatLabel(name)}</span>{active && <Icon name="check" />}</button>
  })
  if (mobile) return <div className="tf-select-wrap"><button type="button" className="tf-select-trigger" onClick={() => show(true)}>
    <span className="tf-select-left"><span className="tf-select-label">API 格式</span></span>
    <span className="tf-select-right"><span className="tf-select-val">{provider.format}</span><md-icon className="tf-chevron">chevron_right</md-icon></span></button>
    {open && <Sheet title="选择 API 格式" close={() => show(false)} cls="is-compact">
      <div className="m-prov-sheet-head"><span className="m-prov-sheet-title">选择 API 格式</span></div><div className="m-prov-format-list" role="listbox">{options}</div>
    </Sheet>}</div>
  return <div className="ai-gw-field"><span className="ai-gw-label">API 格式</span>
    <div ref={ref} className={`ai-format-dropdown ${open ? 'open' : ''}`}><button type="button" className="ai-format-trigger" aria-expanded={open} onClick={() => show(!open)}>
      <span>{formatLabel(provider.format)}</span><Icon name={open ? 'expand_less' : 'expand_more'} /></button>
      {open && <div className="ai-format-menu" role="listbox">{options}</div>}
    </div></div>
}
function Connection({ p, change, mobile, available, adding }: {
  p: Provider; change: (patch: Partial<Provider>) => void; mobile: boolean; available: () => void; adding?: boolean
}) {
  const [visible, reveal] = useState(false)
  const format = <Format provider={p} change={format => change({ format })} mobile={mobile} />
  const key = <div className={mobile ? 'tf-field' : 'ai-gw-field'}>
    <span className={mobile ? 'tf-label' : 'ai-gw-label'}>API Key</span>
    <div className={mobile ? 'm-prov-inline-input' : 'ai-key-input-wrap'}>
      <input type={visible ? 'text' : 'password'} aria-label="API Key" className={`${mobile ? 'tf-input' : 'ai-gw-input'} mono`} autoComplete="off" spellCheck={false}
        placeholder="本地免鉴权可留空" value={p.key} onChange={e => change({ key: e.target.value })} />
      <Action label={visible ? '隐藏密钥' : '查看密钥'} cls={mobile ? 'm-prov-inline-ico' : 'ai-key-eye-btn'} icon={visible ? 'visibility_off' : 'visibility'} run={() => reveal(!visible)} />
    </div></div>
  const url = <input type="text" aria-label="Base URL" autoComplete="off" spellCheck={false} className={`${mobile ? 'tf-input' : 'ai-gw-input'} mono`} value={p.baseUrl} onChange={e => change({ baseUrl: e.target.value })} placeholder="https://api.example.com/v1" />
  if (!mobile) return <div className="ai-gw-form"><label className="ai-gw-field"><span className="ai-gw-label">Base URL</span>{url}</label>{format}{key}</div>
  function toggle(field: 'enabled' | 'cache' | 'balance', label: string) {
    return <div className={`m-prov-switch-row ${field === 'balance' ? 'is-divider' : ''}`}><span className="m-prov-switch-title">{label}</span>
      <Switch value={!!p[field]} label={label} change={() => change({ [field]: !p[field] })} /></div>
  }
  return <div className="m-prov-form-stack">
    <div className="tf-card">{toggle('enabled', '是否启用')}</div>
    <div className="tf-card">
      <label className="tf-field"><span className="tf-label">名称</span><input className="tf-input" value={p.name} placeholder="输入提供商名称" onChange={e => change({ name: e.target.value })} /></label>
      {format}{key}
      <div className="tf-field is-last"><span className="tf-label">API Base Url</span><div className="m-prov-inline-input">{url}
        {!adding && <Action label="可用模型" icon="sync" run={available} cls="m-prov-inline-ico" />}</div></div>
    </div>
    <div className="tf-card">{toggle('cache', '提示缓存 (cache_control)')}{toggle('balance', '获取账户余额')}</div>
  </div>
}
function AddProvider({ close, open }: { close: () => void; open: (id: string) => void }) {
  const { save } = useModels()
  const [draft, update] = useState(newProvider)
  const [error, setError] = useState('')
  function submit() {
    const baseUrl = draft.baseUrl.trim()
    if (!draft.name.trim() || !/^https?:\/\//i.test(baseUrl) || !URL.canParse(baseUrl)) return setError('请填写名称和有效的 HTTP 或 HTTPS 地址')
    save({ ...draft, name: draft.name.trim(), baseUrl })
    close(); open(draft.id)
  }
  return <Sheet title="添加模型供应商" close={close} cls="provider-create"><div className="m-prov-sheet-head"><span className="m-prov-sheet-title">添加模型供应商</span></div>
    <div className="provider-fields"><Connection mobile adding p={draft} change={values => update({ ...draft, ...values })} available={close} /></div>
    {error && <p role="alert">{error}</p>}
    <div className="m-medit-foot"><button className="m-medit-cancel-btn" onClick={close}>取消</button><button className="m-medit-save-btn" onClick={submit}>添加供应商</button></div>
  </Sheet>
}
function Available({ p, change, close }: { p: Provider; change: (models: Model[]) => void; close: () => void }) {
  const [text, search] = useState('')
  const models = [...p.available, ...p.models.filter(m => !p.available.some(a => a.id === m.id))].filter(m => m.id.toLowerCase().includes(text.trim().toLowerCase()))
  function add(items: Model[]) {
    change([...p.models.map(m => items.some(item => item.id === m.id) ? { ...m, enabled: true } : m),
      ...items.filter(m => !p.models.some(current => current.id === m.id)).map(m => ({ ...m, enabled: true }))])
  }
  return <Sheet title="可用模型" close={close}>
    <div className="m-prov-sheet-head"><span className="m-prov-sheet-title">可用模型</span><div className="m-prov-sheet-head-acts">
      {models.length > 0 && <button type="button" className="m-prov-sheet-all" onClick={() => add(models)}>全选 ({models.length})</button>}</div></div>
    <div className="m-prov-avail-list">{models.map(m => {
      const picked = p.models.some(item => item.id === m.id && item.enabled)
      return <div className="m-prov-avail-item" key={m.id}><Summary model={m} />
        <button type="button" aria-label={m.id} aria-pressed={picked} className={`m-prov-avail-toggle ${picked ? 'is-picked' : ''}`}
          onClick={() => picked ? change(p.models.map(item => item.id === m.id ? { ...item, enabled: false } : item)) : add([m])}><Icon name={picked ? 'check' : 'add'} /></button></div>
    })}{!models.length && <div className="ai-gw-models-empty">{text ? '没有匹配的模型' : '暂无可用模型，请手动添加模型'}</div>}</div>
    <div className="m-prov-sheet-search"><input className="m-prov-sheet-input" placeholder="输入模型名称搜索" value={text} onChange={e => search(e.target.value)} /></div>
  </Sheet>
}
function Details({ p, mobile, back, available, show }: { p: Provider; mobile: boolean; back: () => void; available: boolean; show: (open: boolean) => void }) {
  const { save, remove } = useModels()
  const [tab, setTab] = useState(0)
  const [editing, edit] = useState<Model>()
  const [deleting, ask] = useState<Model | 'provider'>()
  const [notice, inform] = useState('')
  const change = (patch: Partial<Provider>) => save({ ...p, ...patch })
  const changeModels = (models: Model[]) => change({ models })
  const addModel = () => edit(newModel(p.brand))
  const open = () => show(true)
  const explain = () => inform('当前仅支持本地配置，尚未接入模型服务，无法测试连通性。')
  const connection = <Connection mobile={mobile} p={p} change={change} available={open} />
  const visible = p.models.filter(m => m.enabled)
  return <>
    {mobile ? <>
      <div className="m-prov-tabs" role="tablist">{['配置', '模型', '高级设置'].map((label, i) => <button key={label} role="tab" aria-selected={tab === i} className={`m-prov-tab ${tab === i ? 'active' : ''}`} onClick={() => setTab(i)}>
        {(i !== 2 || tab === i) && <Icon name={['build','inventory_2','tune'][i]} />}<span>{label}</span></button>)}</div>
      {tab === 0 && connection}
      {tab === 1 && <div className="m-prov-models-list">{visible.map(m => <div className="tf-card m-prov-model-card is-clickable" key={m.id}>
        <div className="m-prov-model-row"><button className="provider-edit" onClick={() => edit(m)}><Summary model={m} showName /></button>
          <Action cls="m-prov-more-btn" icon="delete_outline" label="移除模型" run={() => ask(m)} /></div></div>)}
        {!visible.length && <div className="tf-card m-prov-empty-card"><Icon name="inventory_2" /><strong>当前提供商尚未添加模型</strong><p>点击下方「添加新模型」手动添加。</p></div>}
      </div>}
      {tab === 2 && <div className="m-prov-adv-wrap"><Pairs items={p.headers} change={headers => change({ headers })} /></div>}
      {tab !== 2 && <div className="m-prov-dock-wrap"><div className="m-prov-dock">
        {tab === 1 ? <><Action cls="m-prov-dock-ico" label="打开可用模型列表" icon="inventory_2" run={open} />
          <button className="m-prov-dock-primary" onClick={addModel}><Icon name="add" />添加新模型</button></> : <>
          <Action cls="m-prov-dock-ico" label="测试连通性" icon="electrical_services" run={explain} />
          <Action cls="m-prov-dock-ico is-danger" label="删除供应商" icon="delete_outline" run={() => ask('provider')} />
          <button className="m-prov-dock-primary" onClick={() => {
            const url = p.baseUrl.trim()
            if (p.name.trim() && /^https?:\/\//i.test(url) && URL.canParse(url)) back()
            else inform('请填写名称和有效的地址')
          }}><Icon name="save" />保存</button></>}
      </div></div>}
    </> : <div className="ai-gw-detail">
      <div className="ai-gw-detail-head"><div className="ai-gw-detail-id"><Brand brand={p.brand} name={p.name} /><span className="ai-gw-detail-name">{p.name}</span><span className={`status-pill ${p.enabled ? 'ok' : 'neutral'}`}>{p.enabled ? '已启用' : '已禁用'}</span></div>
        <div className="ai-gw-detail-head-acts"><Switch label="启用或禁用此供应商" value={p.enabled} change={() => change({ enabled: !p.enabled })} />
          <Action cls="ai-gw-icon-btn sm" label="测试连通性" icon="electrical_services" run={explain} /><Action cls="ai-gw-icon-btn sm is-danger" label="删除供应商" icon="delete" run={() => ask('provider')} /></div></div>
      {connection}
      <div className="ai-gw-models-section"><div className="ai-gw-models-head"><span className="ai-gw-label">模型列表 <span className="mono">({p.models.length})</span></span>
        <div className="ai-gw-models-acts"><button type="button" className="m3-tool-btn sm outlined" onClick={open}><Icon name="sync" />可用模型</button>
          <button type="button" className="m3-tool-btn sm tonal" onClick={addModel}><Icon name="add" />添加模型</button></div></div>
        <div className="ai-gw-models-list">{p.models.map(m => <div key={m.id} className={`ai-gw-model-row ${m.enabled ? '' : 'is-disabled'}`}>
          <div className="ai-gw-model-left"><span className="ai-gw-model-id mono">{m.id}</span>{m.ctx && <span className="ai-gw-meta-tag mono">{m.ctx}</span>}
            {m.caps.includes('vision') && <span className="ai-gw-meta-tag">视觉</span>}{m.caps.includes('tools') && <span className="ai-gw-meta-tag">工具</span>}{m.caps.includes('reasoning') && <span className="ai-gw-meta-tag is-reason">思考</span>}</div>
          <div className="ai-gw-model-acts"><Action cls="ai-gw-row-ico" label="测试此模型" icon="electrical_services" run={explain} />
            <Action cls="ai-gw-row-ico" label="编辑模型" icon="edit" run={() => edit(m)} /><Action cls="ai-gw-row-ico is-danger" label="删除模型" icon="delete" run={() => ask(m)} />
            <Switch label={`启用模型 ${m.id}`} value={m.enabled} change={() => changeModels(p.models.map(item => item === m ? { ...m, enabled: !m.enabled } : item))} /></div>
        </div>)}</div>
        {!p.models.length && <div className="ai-gw-models-empty">当前供应商尚未添加模型，请点击「添加模型」手动添加。</div>}
      </div></div>}
    {available && <Available p={p} change={changeModels} close={() => show(false)} />}
    {editing && <Editor provider={p} initial={editing} close={() => edit(undefined)} save={m => {
      changeModels(editing.id ? p.models.map(item => item.id === editing.id ? m : item) : [...p.models, m]); edit(undefined)
    }} />}
    {deleting && <Confirm title={deleting === 'provider' ? '删除供应商' : '删除模型'} confirm="确认删除" onClose={() => ask(undefined)} onConfirm={async () => {
      if (deleting === 'provider') { remove(p.id); back() }
      else changeModels(p.models.filter(m => m.id !== deleting.id))
      ask(undefined)
    }}>确定删除「{deleting === 'provider' ? p.name : deleting.id}」？</Confirm>}
    {notice && <Sheet title="提示" close={() => inform('')}><p>{notice}</p><button type="button" className="m-medit-save-btn" onClick={() => inform('')}>知道了</button></Sheet>}
  </>
}

export function Providers({ mobile = false, detail, open, back }: { mobile?: boolean; detail?: string; open?: (id: string) => void; back?: () => void }) {
  const { providers, selected, select, adding, add, remove } = useModels()
  const [text, search] = useState('')
  const [menu, show] = useState('')
  const [deleting, ask] = useState<Provider>()
  const [available, setAvailable] = useState(false)
  const ref = useDismiss(!!menu, () => show(''))
  const current = mobile ? providers.find(p => p.id === detail) : providers.find(p => p.id === selected) || providers[0]
  const content = current && <Details key={current.id} mobile={mobile} p={current} back={() => back?.()} available={available} show={setAvailable} />
  const list = providers.filter(p => p.name.toLowerCase().includes(text.trim().toLowerCase()))
  return <>
    {mobile ? <div className={`m3-m-mgmt-shell m-prov-shell ${current ? 'has-dock' : ''}`}>
      {current ? content : <><h1 className="m-prov-hero-title">提供商</h1><div className="m-prov-search-pill"><Icon name="search" /><input value={text} onChange={e => search(e.target.value)} placeholder="搜索提供商" /></div>
        <div className="m-prov-list">{list.map(p => <div key={p.id} className={`m-prov-card ${p.enabled ? '' : 'is-disabled'} ${menu === p.id ? 'is-menu-open' : ''}`}>
          <button className="provider-edit" onClick={() => open?.(p.id)}><span className={`m-prov-avatar is-${p.brand}`}>{p.brand === 'gemini' ? '✦' : p.brand === 'openai' ? 'G' : p.brand === 'gateway' ? 'M' : (p.name.trim()[0] || '?').toUpperCase()}</span>
            <span className="m-prov-card-main"><span className="m-prov-card-name">{p.name}</span><span className="m-prov-card-pills"><span className={`m-prov-pill ${p.enabled ? 'is-on' : 'is-off'}`}>{p.enabled ? '启用' : '禁用'}</span><span className="m-prov-pill is-cnt">{p.models.filter(m => m.enabled).length}个模型</span></span></span></button>
          <div className="m-prov-card-more-wrap" ref={menu === p.id ? ref : null}><Action cls="m-prov-card-more-btn" icon="more_vert" label={`${p.name} 更多`} run={() => show(menu ? '' : p.id)} />
            {menu === p.id && <div className="m-prov-card-menu"><button className="m-prov-card-menu-item is-danger" onClick={() => { ask(p); show('') }}><Icon name="delete_outline" />删除</button></div>}</div>
        </div>)}{!providers.length ? <div className="tf-card m-prov-empty-card"><Icon name="hub" /><strong>还没有任何提供商</strong><p>点击右上角「+」或下方按钮添加模型提供商。</p><button type="button" className="m-prov-dock-primary" onClick={() => add(true)}><Icon name="add" />添加提供商</button></div> : !list.length && <div className="ai-gw-models-empty">没有匹配的提供商</div>}</div></>}
    </div> : <section className="m3-settings-card ai-gw-bigcard" aria-label="模型供应商">
      <div className="m3-settings-section-head ai-gw-card-head"><div className="m3-settings-section-heading"><h2 className="m3-settings-section-title">模型供应商</h2></div>
        <div className="ai-gw-head-acts">{current && <Action cls="ai-gw-icon-btn" icon="sync" label="查看可用模型" run={() => setAvailable(true)} />}
          <button type="button" className="m3-tool-btn primary" onClick={() => add(true)}><Icon name="add" />添加供应商</button></div></div>
      <div className="ai-gw-split"><aside className="ai-gw-sidebar" aria-label="供应商列表"><div className="ai-gw-group">
        <div className="ai-gw-group-label">供应商列表</div>
        {providers.map(p => <button type="button" key={p.id} className={`ai-gw-nav-item ${current === p ? 'active' : ''}`} onClick={() => select(p.id)}>
          <Brand brand={p.brand} name={p.name} /><span className="ai-gw-nav-name">{p.name}</span><span className={`ai-gw-status-dot ${!p.enabled ? 'is-off' : p.models.some(m => m.enabled) ? 'is-ok' : 'is-warn'}`} /></button>)}
        {!providers.length && <div className="ai-gw-group-empty">还没有任何提供商</div>}
      </div></aside>{content || <div className="ai-gw-detail"><div className="ai-gw-models-empty">还没有任何提供商，点击右上角「添加供应商」开始添加。</div></div>}</div>
    </section>}
    {adding && <AddProvider close={() => add(false)} open={open || select} />}
    {deleting && <Confirm title="删除供应商" confirm="确认删除" onClose={() => ask(undefined)} onConfirm={async () => { remove(deleting.id); ask(undefined) }}>确定删除「{deleting.name}」？</Confirm>}
  </>
}
