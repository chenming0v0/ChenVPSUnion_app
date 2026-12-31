import { useState } from 'react'
import { Icon } from '../../components/md'
import { efforts, policies, roles, type Provider } from './catalog'
import { useModels } from './ModelContext'
import { Brand, Sheet, Summary, Switch, useDismiss } from './Parts'

function enabled(providers: Provider[]) {
  return providers.filter(p => p.enabled).map(p => ({ ...p, models: p.models.filter(m => m.enabled) })).filter(p => p.models.length)
}
function Privacy({ mobile }: { mobile: boolean }) {
  const { privacy, toggle } = useModels()
  return <div className={mobile ? 'm-model-seg-group is-switches' : 'm3-settings-toggle-grid'}>
    {policies.map(([title, help], i) => <div key={title} className={mobile ? 'm-model-seg-row is-static' : 'm3-settings-toggle-card'}>
      {mobile ? <span className="m-model-seg-label">{title}</span> : <div><div className="m3-settings-field-label">{title}</div><div className="m3-settings-field-help">{help}</div></div>}
      <Switch label={title} value={privacy[i]} change={() => toggle(i)} />
    </div>)}
  </div>
}
function RoleRow({ index, choices }: { index: number; choices: Provider[] }) {
  const { routes, assign } = useModels()
  const role = roles[index], route = routes[index]
  const [menu, set] = useState('')
  const [hover, focus] = useState('')
  const active = choices.find(p => p.id === hover)
  const selected = choices.find(p => p.id === route.provider && p.models.some(m => m.id === route.model))
  const ref = useDismiss(!!menu, () => set(''))
  function trigger(name: string) { focus(''); set(menu === name ? '' : name) }
  const model = menu === 'model', effort = menu === 'effort'
  return <div ref={ref} className={`ai-role-row ${menu ? 'is-menu-open' : ''}`}>
    <div className="ai-role-left"><span className={`ai-role-ico ${role.tone}`}><Icon name={role.icon} /></span>
      <div className="ai-role-info"><div className="ai-role-title-row"><span className="ai-role-title">{role.title}</span><span className="ai-role-badge">{role.badge}</span></div>
        <div className="ai-role-desc">{role.detail}</div></div>
    </div>
    <div className="ai-role-controls">
      <div className={`ai-role-dropdown is-model ${model ? 'open' : ''}`}>
        <button type="button" className="ai-role-picker-trigger" aria-expanded={model} aria-label={`${role.title} 使用模型`} onClick={() => trigger('model')}>
          <span className="ai-role-trigger-text mono">{selected ? `${selected.name} / ${route.model}` : choices.length ? '未选择模型' : '暂无可用模型'}</span>
          <md-icon className="ai-role-trigger-chevron">{model ? 'expand_less' : 'expand_more'}</md-icon>
        </button>
        {model && <div className="ai-cascade-pop">
          <div className="ai-cascade-prov-pane">
            {!choices.length && <div className="ai-cascade-empty">暂无可用模型，请先添加提供商并启用模型</div>}
            {choices.map(p => <button key={p.id} type="button" className={`ai-cascade-prov-opt ${p === active ? 'active' : ''} ${p === selected ? 'is-current' : ''}`}
              onMouseEnter={() => focus(p.id)} onFocus={() => focus(p.id)} onClick={() => focus(p.id)}>
              <span className="ai-cascade-prov-left"><md-icon className="ai-casc-arrow">chevron_left</md-icon><span className="ai-cascade-prov-name">{p.name}</span><span className="ai-cascade-prov-tag">{p.brand === 'local' ? '本地' : 'API'}</span></span>
              <span className="ai-cascade-prov-right">{p === selected && <md-icon className="ai-casc-check">check</md-icon>}</span>
            </button>)}
            {selected && <button type="button" className="ai-cascade-prov-opt" onClick={() => { assign(index, { provider: '', model: '' }); set('') }}>
              <span className="ai-cascade-prov-left"><Icon name="close" /><span className="ai-cascade-prov-name">清除选择</span></span>
            </button>}
          </div>
          {active && <div className="ai-cascade-sub is-active" role="listbox" aria-label={`${active.name} 模型列表`}>
            {active.models.map(m => {
              const current = active === selected && route.model === m.id
              return <button type="button" key={m.id} role="option" aria-selected={current} className={`ai-cascade-model-opt ${current ? 'selected' : ''}`}
                onClick={() => { assign(index, { provider: active.id, model: m.id }); set('') }}>
                <span className="ai-cascade-model-main"><span className="ai-cascade-model-name mono">{m.id}</span>
                  {m.caps.includes('vision') && <span className="ai-cascade-cap">视觉</span>}
                  {m.caps.includes('reasoning') && <span className="ai-cascade-cap is-reason">思考</span>}
                  {m.caps.includes('tools') && <span className="ai-cascade-cap">工具</span>}
                </span>{current && <md-icon className="ai-casc-check">check</md-icon>}
              </button>
            })}
          </div>}
        </div>}
      </div>
      <div className={`ai-role-dropdown is-effort ${effort ? 'open' : ''}`}>
        <button type="button" className="ai-role-picker-trigger is-effort" aria-expanded={effort} aria-label={`${role.title} 思考深度`} onClick={() => trigger('effort')}>
          <span className="ai-effort-trigger-left"><md-icon className="ai-effort-btn-ico">psychology</md-icon>{efforts[route.effort]}</span>
          <md-icon className="ai-role-trigger-chevron">{effort ? 'expand_less' : 'expand_more'}</md-icon>
        </button>
        {effort && <div className="ai-effort-menu" role="listbox">{efforts.map((label, i) => <button key={label} type="button" role="option" aria-selected={i === route.effort}
          className={`ai-effort-opt ${i === route.effort ? 'selected' : ''}`} onClick={() => { assign(index, { effort: i }); set('') }}>
          <span>{label}</span>{i === route.effort && <md-icon className="ai-casc-check">check</md-icon>}
        </button>)}</div>}
      </div>
    </div>
  </div>
}
export function Routing({ manage }: { manage: () => void }) {
  const { providers } = useModels()
  const choices = enabled(providers)
  return <section className="m3-settings-card ai-routing-bigcard" aria-label="模型分工">
    <div className="m3-settings-section-head ai-gw-card-head"><div className="m3-settings-section-heading"><h2 className="m3-settings-section-title">模型分工</h2></div>
      <div className="ai-gw-head-acts"><span className="status-pill primary">{providers.filter(p => p.enabled).length} 家供应商 · {choices.flatMap(p => p.models).length} 个可用模型</span>
        <button type="button" className="m3-tool-btn outlined" onClick={manage}><Icon name="hub" />管理供应商</button></div></div>
    <div className="ai-role-section-label">内置任务分工 <span className="mono">{roles.length} 项</span></div>
    <div className="ai-role-list">{roles.map((r, index) => <RoleRow key={r.title} index={index} choices={choices} />)}</div>
    <div className="ai-routing-safety-block"><div className="ai-role-section-label">凭据整理安全策略</div><Privacy mobile={false} /></div>
  </section>
}

function Picker({ index, close }: { index: number; close: () => void }) {
  const { providers, routes, assign } = useModels()
  const [filter, select] = useState('')
  const [text, search] = useState('')
  const groups = enabled(providers)
  const hasSelection = !!(routes[index].provider && routes[index].model)
  const matches = groups.filter(p => !filter || p.id === filter).map(p => ({ ...p, models: p.models.filter(m => `${m.id} ${p.name}`.toLowerCase().includes(text.trim().toLowerCase())) })).filter(p => p.models.length)
  return <Sheet title="选择模型" close={close} cls="m-mpicker-sheet">
    <div className="m-mpicker-search"><Icon name="search" /><input value={text} onChange={e => search(e.target.value)} placeholder="输入模型名称搜索" /></div>
    <div className="m-mpicker-scroll">
      {!matches.length && <div className="ai-gw-models-empty">{!groups.length ? '暂无可用模型，请先添加提供商并启用模型' : '没有匹配的模型'}</div>}
      {matches.map(p => <div key={p.id} className="m-mpicker-group">
        <div className="m-mpicker-group-head"><Icon name="expand_more" /><span>{p.name}</span></div>
        <div className="m-mpicker-cards">{p.models.map(m => {
          const selected = routes[index].provider === p.id && routes[index].model === m.id
          return <button key={m.id} className={`m-mpicker-card ${selected ? 'is-selected' : ''}`} aria-pressed={selected} onClick={() => { assign(index, { provider: p.id, model: m.id }); close() }}>
            <Summary model={m} /><md-icon className="m-mpicker-end-ico">{selected ? 'check_circle' : 'favorite_border'}</md-icon></button>
        })}</div>
      </div>)}
    </div>
    {(groups.length > 0 || hasSelection) && <div className="m-mpicker-prov-bar">
      {hasSelection && <button type="button" className="m-mpicker-prov-btn" onClick={() => { assign(index, { provider: '', model: '' }); close() }}>清除选择</button>}
      {groups.length > 0 && <button className={`m-mpicker-prov-btn ${filter ? '' : 'active'}`} onClick={() => select('')}>全部</button>}
      {groups.map(p => <button key={p.id} className={`m-mpicker-prov-btn ${filter === p.id ? 'active' : ''}`} onClick={() => select(p.id)}><span className="m-mpicker-prov-dot">{p.name[0]}</span>{p.name}</button>)}
    </div>}
  </Sheet>
}
function Budget({ index, close }: { index: number; close: () => void }) {
  const { routes, assign } = useModels()
  const current = routes[index].effort
  return <Sheet title="调整思考深度" close={close} cls="m-effort-sheet">
    <div className="m-effort-sheet-top"><div className="m-effort-sheet-copy">
      <div className="m-effort-sheet-kicker">调整思考深度</div><div className="m-effort-sheet-val">{efforts[current]}</div>
      <div className="m-effort-sheet-note">并非所有模型都支持深度调整。请参考模型和提供商文档。</div></div>
      <div className="m-effort-clover"><svg viewBox="0 0 64 64" width="64" height="64"><path fill="currentColor" d="M32 3c5.5 0 9.6 3.7 13.3 6.2 3.7 2.5 8.9 2.6 11.7 6.8 2.8 4.2 1.8 9.2 3.4 13.6 1.6 4.4 4.1 8.8 1.5 13.4-2.6 4.6-7.7 5.5-11.4 8.2-3.7 2.7-5.6 7.8-10.7 9-5.1 1.2-9.8-1.9-14.4-1.9s-9.3 3.1-14.4 1.9c-5.1-1.2-7-6.3-10.7-9-3.7-2.7-8.8-3.6-11.4-8.2-2.6-4.6-.1-9 1.5-13.4 1.6-4.4.6-9.4 3.4-13.6 2.8-4.2 8-4.3 11.7-6.8C22.4 6.7 26.5 3 32 3z" /></svg><Icon name="lightbulb" /></div>
    </div>
    <div className="m-effort-slider-wrap"><div className="m-effort-track"><div className="m-effort-track-fill" style={{ width: `${current * 25}%` }} />
      <div className="m-effort-track-dots">{efforts.map((label, i) => <span key={label} className={`m-effort-stop-dot ${i <= current ? 'is-passed' : ''}`} />)}</div>
    </div><input className="m-effort-range-input" type="range" aria-label="思考预算" min={0} max={4} value={current} onChange={e => assign(index, { effort: +e.target.value })} /></div>
    <div className="m-effort-slider-labels">{efforts.map((label, i) => <button key={label} className={`m-effort-step-lbl ${i === current ? 'active' : ''}`} onClick={() => assign(index, { effort: i })}>{label}</button>)}</div>
  </Sheet>
}
export function MobileRouting() {
  const { providers, routes } = useModels()
  const [picker, pick] = useState<number>()
  const [budget, set] = useState<number>()
  return <div className="m3-m-mgmt-shell m-prov-shell m-model-settings-shell">
    <h1 className="m-prov-hero-title">模型设置</h1>
    <div className="m-model-groups">{roles.map((role, i) => {
      const route = routes[i]
      const model = providers.find(p => p.enabled && p.id === route.provider)?.models.find(m => m.enabled && m.id === route.model)
      return <div key={role.title} className="m-model-seg-group">
        <div className="m-model-role-card"><div className="m-model-role-head"><span className={`m-model-role-ico ${role.tone}`}><Icon name={role.icon} /></span>
          <div className="m-model-role-meta"><div className="m-model-role-title">{i === 2 ? '快速模型' : role.title}</div><div className="m-model-role-desc">{role.desc}</div></div></div>
          <button className="m-model-pill-trigger" onClick={() => pick(i)}><span className="m-model-pill-left">
            {model ? <Brand brand={model.brand} name={model.id} /> : <Icon name="auto_awesome" />}<span className="m-model-pill-name mono">{model?.id || '未选择模型'}</span>
          </span><md-icon className="m-model-pill-chevron">expand_more</md-icon></button></div>
        <button className="m-model-seg-row" onClick={() => set(i)}><span className="m-model-seg-label">思考预算</span><span className="m-model-effort-pill"><Icon name="lightbulb" /><span>{efforts[route.effort]}</span></span></button>
      </div>
    })}<Privacy mobile /></div>
    {picker !== undefined && <Picker index={picker} close={() => pick(undefined)} />}
    {budget !== undefined && <Budget index={budget} close={() => set(undefined)} />}
  </div>
}
