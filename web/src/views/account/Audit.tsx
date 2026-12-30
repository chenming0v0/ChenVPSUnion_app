import { useContext, useEffect, useRef, useState } from 'react'
import { query } from '../../api/client'
import { useMobile, useRemote } from '../../api/hooks'
import type { AuditEntry } from '../../api/types'
import { AsyncState, Empty, Panel } from '../../components/Common'
import { searchText, time } from '../../components/format'
import { Button, Field, Icon } from '../../components/md'
import { AccessHeader, AccessNavigation } from '../access/AccessNavigation'
import { accountTime } from './accountTime'
import { useProfile, useRevision, useServers } from '../../stores/app'
import '../access/mobile-access.css'
import './mobile-audit.css'
import './audit.css'

export const actionNames: Record<string, string> = {
  'profile.name': '修改姓名',
  'profile.email': '修改登录邮箱',
  'profile.phone': '修改联系电话',
  'profile.backupEmail': '修改辅助邮箱',
  'profile.avatar': '修改头像',
  'profile.language': '修改语言偏好',
  'profile.timezone': '修改日志时区',
  'profile.newPassword': '修改账号密码',
  'setup.init': '创建所有者账号',
  'auth.login': '登录',
  'auth.failed': '登录失败',
  'member.create': '创建成员账号',
  'member.remove': '移除成员',
  'team.sharing.pause': '暂停团队集群共享',
  'team.sharing.resume': '恢复团队集群共享',
  'member.update.active': '更新成员权限或恢复访问',
  'member.update.paused': '暂停成员访问',
  'token.issue': '签发 Token',
  'token.active': '恢复 Token',
  'token.paused': '暂停 Token',
  'token.revoked': '永久吊销 Token',
  'note.create': '写备忘',
  'note.update': '更新备忘',
  'note.delete': '删除备忘',
  'server.add': '接入主机',
  'server.remove': '移除主机',
  'agent.enroll': '注册探针',
  'agent.reset': '轮换注册凭据',
  'session.revoke': '撤销会话',
  'totp.enable': '启用两步验证',
  'totp.disable': '关闭两步验证',
  'auth.2fa.totp': '两步验证（验证器）',
  'auth.2fa.offline_code': '两步验证（离线安全码）',
  'auth.2fa.email': '两步验证（邮箱码）',
  'auth.2fa.backup': '两步验证（备用码）',
  'auth.2fa.prompt': '两步验证（客户端提示）',
  'auth.prompt.approve': '批准客户端登录提示',
  'auth.prompt.reject': '拒绝客户端登录提示',
  'auth.risk.alert': '高风险登录拦截提醒',
  'passkey.add': '绑定通行密钥/生物识别',
  'passkey.remove': '移除通行密钥/生物识别',
  'passkey.login': '通行密钥/指纹登录',
  'offline_code.rotate': '轮换离线安全码种子',
  'backup_codes.regenerate': '重新生成备用码',
  'trusted_device.remove': '移除信任设备',
  'trusted_device.clear': '清空全部信任设备',
  'mail.config': '更新邮件发信配置',
  'mail.test': '发送测试邮件',
  'ssh.connect': '连接 SSH',
  'group.create': '创建工作组',
  'group.update': '更新工作组',
  'group.delete': '删除工作组',
  'group.assign': '调整工作组成员',
  'registry.add': '添加仓库',
  'registry.remove': '移除仓库',
  'docker.logs': '查看容器日志',
  'docker.exec': '连接容器终端',
  'docker.mirrors.draft': '保存镜像加速配置草稿',
}

interface AuditProps {
  serverId?: string
  desktopQuery?: string
  onPageQuery?: (value: string) => void
}

export function Audit({ serverId, desktopQuery = '', onPageQuery }: AuditProps) {
  const mobile = useMobile()
  const [host, choose] = useState(serverId ?? '')
  const [search, setSearch] = useState('')
  const result = useRemote<AuditEntry[]>(`/audit?${query({ serverId: host })}`, useRevision())
  const keyword = serverId ? search : onPageQuery ? desktopQuery : desktopQuery || search
  const list = (result.data ?? []).filter((item) =>
    searchText(
      keyword,
      item.actor,
      item.action,
      actionNames[item.action],
      item.target,
      item.ip,
    ),
  )
  if (!serverId) {
    return (
      <AuditList result={result} list={list} host={host} choose={choose}
        keyword={keyword} setKeyword={onPageQuery ?? setSearch} />
    )
  }
  if (!mobile) {
    return (
      <section className="stack sd-host-audit">
        <div className="spread">
          <h3 className="inline"><Icon name="history" />本机最近操作日志 ({list.length})</h3>
          <input type="search" aria-label="搜索日志" placeholder="搜索日志" value={search}
            onChange={(event) => setSearch(event.target.value)} />
        </div>
        <AsyncState value={result} />
        {!result.error && !result.loading && !list.length && <p className="muted">暂无匹配的操作记录</p>}
        <HostLogList items={list} serverId={serverId} />
      </section>
    )
  }
  return (
    <section className="stack">
      <h3>主机操作日志</h3>
      <div className="stack">
        <Field
          type="search"
          label="搜索日志"
          placeholder="操作人、操作、对象或 IP"
          value={search}
          onValue={setSearch}
        />
      </div>
      <AsyncState value={result} />
      {!result.error && !result.loading && !list.length && (
        <Empty title="暂无匹配的操作记录" icon="history" />
      )}
      {!!list.length && (
        <div className="card stack">
          {list.map((item) => (
            <article className="inline audit-entry" key={item.id}>
              <Icon name="history" />
              <div className="grow">
                <div className="spread">
                  <strong className="break">{actionNames[item.action] ?? item.action}</strong>
                  <time className="subtle small">{time(item.createdAt)}</time>
                </div>
                <p>{item.target}</p>
                <p className="muted">
                  {item.actor} · {item.ip}
                </p>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  )
}

function HostLogList({ items, serverId }: { items: AuditEntry[]; serverId: string }) {
  const [selected, select] = useState('')
  const detail = items.find((item) => item.id === selected)
  const host = useServers().find((item) => item.id === serverId)
  return (
    <div className="sd-log-list">
      {items.map((item) => (
        <button key={item.id} type="button" className="sd-log-row" onClick={() => select(item.id)}>
          <span className="grow">
            <span className="inline">{actionNames[item.action] ?? item.action}<ResultBadge item={item} /></span>
            <small>{item.actor} · {item.ip}</small>
          </span>
          <time className="mono" dateTime={item.createdAt} title={auditTime(item)}>{time(item.createdAt, true)}</time>
        </button>
      ))}
      {detail && <AuditDetail item={detail} server={host?.name ?? serverId} onClose={() => select('')} />}
    </div>
  )
}

function auditTime(item: AuditEntry) {
  return time(item.createdAt).replaceAll('/', '-')
}

// Socket events are written before connection, unlike completed transactional actions.
function outcome({ action }: AuditEntry) {
  if (action.endsWith('.failed')) return '失败'
  if (action.endsWith('.request') || ['ssh.connect', 'docker.exec', 'docker.logs'].includes(action)) return '已请求'
  if (action.endsWith('.success') || Object.hasOwn(actionNames, action)) return '成功'
  return '已记录'
}

function sourceOf({ actor }: AuditEntry) {
  if (actor.includes(' · Token ')) return 'API Token'
  if (actor === 'cvu-agent') return '探针'
  if (actor === '匿名') return '匿名'
  if (actor.includes('(APK)')) return '手机 APK'
  // The API does not distinguish browser and app sessions for ordinary accounts.
  return '账号操作'
}

function sourceIcon(item: AuditEntry) {
  switch (sourceOf(item)) {
    case 'API Token': return 'key'
    case '手机 APK': return 'smartphone'
    case '探针': return 'dns'
    case '匿名': return 'person_off'
    default: return 'computer'
  }
}

function ResultBadge({ item }: { item: AuditEntry }) {
  const state = outcome(item)
  const tone = state === '失败' ? 'err' : state === '成功' ? 'ok' : 'neutral'
  return <span className={`status-pill ${tone}`}>{state}</span>
}

function exportLogs(items: AuditEntry[]) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([JSON.stringify(items, null, 2)], { type: 'application/json' }))
  link.download = `audit-${new Date().toISOString().slice(0, 10)}.json`
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}

interface AuditListProps {
  result: ReturnType<typeof useRemote<AuditEntry[]>>
  list: AuditEntry[]
  host: string
  choose: (value: string) => void
  keyword: string
  setKeyword: (value: string) => void
}

function AuditList({ result, list, host, choose, keyword, setKeyword }: AuditListProps) {
  const hosts = useServers()
  const mobile = useMobile()
  const sheet = useContext(AccessNavigation)
  const { user } = useProfile()
  const top = useRef<HTMLElement>(null)
  const [tools, showTools] = useState(false)
  const [source, setSource] = useState('')
  const [status, setStatus] = useState('')
  const [draft, setDraft] = useState(keyword)
  const [detail, expand] = useState('')
  const [current, setCurrent] = useState(1)
  const [size, setSize] = useState(10)
  const [compact, setCompact] = useState(() => {
    try { return localStorage.getItem('cvu_mgmt_compact') === '1' } catch { return false }
  })
  useEffect(() => setDraft(keyword), [keyword])
  useEffect(() => {
    setCurrent(1)
    expand('')
  }, [host, source, status, keyword, mobile, size])

  const all = result.data ?? []
  const active = [host, source, status, keyword.trim()].filter(Boolean).length
  const filtered = list.filter((item) =>
    (!source || source === sourceOf(item)) && (!status || outcome(item) === status),
  )
  const pageSize = mobile ? 10 : size
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize))
  const page = Math.min(current, pages)
  const offset = (page - 1) * pageSize
  const rows = filtered.slice(offset, offset + pageSize)
  const selected = rows.find((item) => item.id === detail)
  const serverName = (item: AuditEntry) => hosts.find((h) => h.id === item.serverId)?.name || item.serverId || '全集群'
  function jump(next: number) {
    if (!Number.isInteger(next) || next < 1 || next > pages || next === page) return
    setCurrent(next)
    expand('')
    if (sheet) top.current?.querySelector('.m-acc-scroll')?.scrollTo(0, 0)
    else top.current?.closest(mobile ? '.m-scroller' : '.shell')?.scrollTo(0, 0)
  }
  function reset() {
    choose('')
    setSource('')
    setStatus('')
    setKeyword('')
    setDraft('')
    setCurrent(1)
  }

  function submit() {
    setKeyword(draft.trim())
    setCurrent(1)
    result.reload()
  }
  function toggleCompact() {
    setCompact(!compact)
    try { localStorage.setItem('cvu_mgmt_compact', compact ? '0' : '1') } catch { /* Session only. */ }
  }

  const sources = new Set<string>(all.map(sourceOf))
  if (source) sources.add(source)
  const filters = (
    <>
      <div className="m3-search-box">
        <Icon name="search" />
        <input className="m3-tool-input" aria-label="搜索动作、详情、来源、IP" autoComplete="off"
          placeholder={mobile ? '搜索动作、详情、来源、IP...' : '动作 / 详情 / 来源 / IP'}
          value={draft} onChange={(e) => setDraft(e.target.value)} />
      </div>
      <span className="m3-select-wrap">
        <select className="m3-tool-select" aria-label={mobile ? '来源' : '访问来源'} value={source}
          onChange={(e) => setSource(e.target.value)}>
          <option value="">全部来源</option>
          {[...sources].map((label) => <option key={label}>{label}</option>)}
        </select>
        <Icon name="expand_more" />
      </span>
      <span className="m3-select-wrap">
        <select className="m3-tool-select" aria-label={mobile ? '主机范围' : '目标主机'} value={host}
          onChange={(e) => choose(e.target.value)}>
          <option value="">全部主机</option>
          {hosts.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
        <Icon name="expand_more" />
      </span>
      <span className="m3-select-wrap">
        <select className="m3-tool-select" aria-label={mobile ? '结果' : '执行结果'} value={status}
          onChange={(e) => setStatus(e.target.value)}>
          <option value="">全部结果</option>
          <option>成功</option><option>失败</option><option>已请求</option>
          {(status === '已记录' || all.some((item) => outcome(item) === '已记录')) && <option>已记录</option>}
        </select>
        <Icon name="expand_more" />
      </span>
    </>
  )

  if (!mobile) return (
    <section className="audit-page" aria-label="操作日志" ref={top}>
      <header className="audit-head">
        <div className="audit-title">
          <Icon name="history" /><h1>操作日志</h1>
          <span className="mono" title="当前主机范围内最近 500 条记录">{all.length}</span>
        </div>
        <div className="audit-summary">
          {['成功', '失败'].map((label) => (
            <button key={label} type="button" aria-pressed={status === label}
              className={`m3-mgmt-summary-tag ${label === '成功' ? 'ok' : 'err'} ${status === label ? 'active' : ''}`}
              onClick={() => setStatus(status === label ? '' : label)}>
              {label} {all.filter((item) => outcome(item) === label).length}
            </button>
          ))}
          <button type="button" className="audit-density" aria-pressed={compact} onClick={toggleCompact} title="切换列表密度">
            <Icon name={compact ? 'density_small' : 'view_agenda'} /><span>紧凑列表</span>
          </button>
        </div>
      </header>
      <form className="audit-tools" onSubmit={(event) => { event.preventDefault(); submit() }}>
        {filters}
        <div className="audit-actions">
          <button type="submit" className="m3-tool-btn tonal">查询</button>
          <button type="button" className="m3-tool-btn outlined" onClick={reset}>重置</button>
          <button type="button" className="m3-tool-btn outlined" disabled={!filtered.length} onClick={() => exportLogs(filtered)}>
            <Icon name="download" /><span>导出 JSON</span>
          </button>
        </div>
      </form>
      <AsyncState value={result} />
      {!!rows.length && (
        <div className="audit-table-wrap">
          <table className={compact ? 'is-compact' : ''} aria-label="操作日志">
            <thead>
              <tr>{['时间', '来源 / IP', '目标主机', '动作', '详情', '结果', '操作'].map((label) => (
                <th key={label} scope="col">{label}</th>
              ))}</tr>
            </thead>
            <tbody>
              {rows.map((item) => {
                const [date, clock] = auditTime(item).split(' ')
                const server = serverName(item)
                const action = actionNames[item.action] ?? item.action
                return (
                  <tr key={item.id} className={detail === item.id ? 'is-active-detail' : ''} onClick={() => expand(item.id)}>
                    <td className="mono">
                      <time dateTime={item.createdAt}>{date}</time>
                      <div className="audit-sub">{clock}</div>
                    </td>
                    <td>
                      <div className="audit-source">
                        <span className="audit-source-icon" title={sourceOf(item)}><Icon name={sourceIcon(item)} /></span>
                        <div className="grow">
                          <div className="audit-actor ellipsis" title={item.actor}>{item.actor}</div>
                          <div className="audit-sub mono ellipsis" title={item.ip}>{item.ip}</div>
                        </div>
                      </div>
                    </td>
                    <td><span className="status-pill neutral"><span className="ellipsis" title={server}>{server}</span></span></td>
                    <td><div className="ellipsis" title={action}>{action}</div></td>
                    <td><div className="audit-target ellipsis" title={item.target}>{item.target || '—'}</div></td>
                    <td><ResultBadge item={item} /></td>
                    <td><button type="button" className="m3-row-btn" aria-haspopup="dialog" aria-label={`详情 ${action}`}>详情</button></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      {!rows.length && !result.loading && !result.error && (
        <div className="audit-empty">
          <Icon name="search_off" />暂无匹配的操作日志
          <Button variant="outline" onClick={reset}>重置筛选</Button>
        </div>
      )}
      {result.data && (
        <footer className="audit-foot">
          <span>显示第 {rows.length ? offset + 1 : 0} - {offset + rows.length} 条，共 {filtered.length} 条</span>
          <nav aria-label="操作日志分页">
            <button className="m3-page-btn" aria-label="上一页" disabled={page <= 1} onClick={() => jump(page - 1)}><Icon name="chevron_left" /></button>
            {Array.from({ length: pages }, (_, i) => i + 1).map((n) => (
              <button key={n} className={`m3-page-btn ${page === n ? 'active' : ''}`}
                aria-current={page === n ? 'page' : undefined} onClick={() => jump(n)}>{n}</button>
            ))}
            <button className="m3-page-btn" aria-label="下一页" disabled={page >= pages} onClick={() => jump(page + 1)}><Icon name="chevron_right" /></button>
            <span className="m3-select-wrap">
              <select className="m3-tool-select" aria-label="每页条数" value={size} onChange={(e) => setSize(Number(e.target.value))}>
                {[10, 20, 50].map((n) => <option key={n} value={n}>每页 {n} 条</option>)}
              </select>
              <Icon name="expand_more" />
            </span>
          </nav>
        </footer>
      )}
      {selected && <AuditDetail item={selected} server={serverName(selected)} onClose={() => expand('')} />}
    </section>
  )

  return (
    <section className="mobile-audit" ref={top}>
      <AccessHeader title={`操作日志 (${filtered.length})`} back="security" />
      <div className={sheet ? 'm-acc-scroll' : 'm-sub-body'}>
        <div className="m3-m-mgmt-shell">
          <div className="m3-m-mgmt-head">
            <span className="m3-m-mgmt-title">
              <Icon name="history" />
              <span>操作日志</span>
            </span>
            <div className="m3-m-summary-row">
              <span className="m3-mgmt-summary-tag">全部 {all.length}</span>
              <span className="m3-mgmt-summary-tag ok">成功 {all.filter((item) => outcome(item) === '成功').length}</span>
              <span className="m3-mgmt-summary-tag err">失败 {all.filter((item) => outcome(item) === '失败').length}</span>
            </div>
          </div>
          <button type="button" className="m3-m-tools-toggle" aria-expanded={tools} onClick={() => showTools(!tools)}>
            <Icon name={tools ? 'visibility_off' : 'visibility'} />
            <span>{tools ? '隐藏操作项' : '显示操作项'}{active ? `（${active}）` : ''}</span>
          </button>
          {tools && (
            <form className="m3-m-tools-panel" onSubmit={(event) => { event.preventDefault(); submit() }}>
              {filters}
              <div className="m3-m-tools-grid">
                <button type="submit" className="m3-tool-btn primary sm">查询</button>
                <button type="button" className="m3-tool-btn outlined sm" onClick={reset}>重置</button>
              </div>
              <div className="m3-m-tools-grid">
                <button type="button" className="m3-tool-btn outlined sm" disabled={!filtered.length} onClick={() => exportLogs(filtered)}>
                  <Icon name="download" /><span>导出 JSON</span>
                </button>
                <button type="button" className="m3-tool-btn outlined sm" onClick={result.reload}>
                  <Icon name="refresh" /><span>刷新</span>
                </button>
              </div>
            </form>
          )}
          <AsyncState value={result} />
          {rows.map((item) => {
            const action = actionNames[item.action] ?? item.action
            const server = serverName(item)
            const actor = [item.actor, item.ip].filter(Boolean).join(' · ')
            return (
              <article className="m3-kv-card" key={item.id}>
                <div className="m3-kv-row"><span className="m3-kv-k">时间</span>
                  <time className="m3-kv-v mono" dateTime={item.createdAt}>{user.timezone || user.language ? accountTime(item.createdAt, user) : auditTime(item)}</time>
                </div>
                <div className="m3-kv-row"><span className="m3-kv-k">来源 / IP</span>
                  <span className="m3-kv-v"><span className="ellipsis">{actor}</span></span>
                </div>
                <div className="m3-kv-row"><span className="m3-kv-k">主机</span>
                  <span className="m3-kv-v"><span className="status-pill neutral"><span className="ellipsis">{server}</span></span></span>
                </div>
                <div className="m3-kv-row"><span className="m3-kv-k">动作</span>
                  <span className="m3-kv-v"><span className="ellipsis">{action}</span></span>
                </div>
                <div className="m3-kv-row"><span className="m3-kv-k">结果</span>
                  <span className="m3-kv-v"><ResultBadge item={item} /></span>
                </div>
                <div className="m3-kv-foot">
                  <button type="button" className="m3-row-btn" aria-haspopup="dialog"
                    aria-label={`详情 ${action}`} onClick={() => expand(item.id)}>
                    <Icon name="visibility" />详情
                  </button>
                </div>
              </article>
            )
          })}
          {!result.loading && !result.error && !filtered.length && (
            <div className="m-empty-card">
              <Icon name="search_off" /><div className="m-empty-title">暂无匹配日志</div>
              <Button variant="outline" onClick={reset}>重置筛选</Button>
            </div>
          )}
          {!!filtered.length && (
            <nav className="m3-m-pager" aria-label="操作日志分页">
              <button className="m3-page-btn" aria-label="上一页" disabled={page <= 1} onClick={() => jump(page - 1)}><Icon name="chevron_left" /></button>
              <span className="mono">{page} / {pages}</span>
              <button className="m3-page-btn" aria-label="下一页" disabled={page >= pages} onClick={() => jump(page + 1)}><Icon name="chevron_right" /></button>
              <label className="m3-m-pager-jump">跳至
                <input type="number" min={1} max={pages} className="m3-m-pager-input" aria-label="跳转页码"
                  onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }}
                  onBlur={(e) => { jump(e.target.valueAsNumber); e.target.value = '' }} />页
              </label>
            </nav>
          )}
        </div>
      </div>
      {selected && <AuditDetail item={selected} server={serverName(selected)} onClose={() => expand('')} />}
    </section>
  )
}

function AuditDetail({ item, server, onClose }: { item: AuditEntry; server: string; onClose: () => void }) {
  const { user } = useProfile()
  const host = useServers().find((h) => h.id === item.serverId)
  const json = JSON.stringify(item, null, 2)
  const [copyState, setCopyState] = useState('复制 JSON')
  async function copy() {
    try {
      await navigator.clipboard.writeText(json)
      setCopyState('已复制')
    } catch {
      setCopyState('请手动复制')
    }
  }
  return (
    <Panel title="日志详情" className="audit-sheet" onClose={onClose}>
      <div className="panel-body stack">
        <div className="audit-identity">
          <span className="d-create-head-ico"><Icon name={sourceIcon(item)} /></span>
          <div className="grow">
            <div className="row"><strong>{actionNames[item.action] ?? item.action}</strong><ResultBadge item={item} /></div>
            <time className="mono" dateTime={item.createdAt}>{user.timezone || user.language ? accountTime(item.createdAt, user) : auditTime(item)}</time>
          </div>
        </div>
        <dl>
          <dt>日志 ID</dt><dd className="mono">{item.id}</dd>
          <dt>操作来源</dt><dd>{item.actor}</dd>
          <dt>访问渠道</dt><dd>{sourceOf(item)}</dd>
          <dt>客户端 IP</dt><dd className="mono">{item.ip || '—'}</dd>
          <dt>目标主机</dt>
          <dd>{host && <span className={`audit-dot ${host.status}`} />}{server} {host && <code>{host.ip}</code>}</dd>
        </dl>
        <hr />
        <section>
          <h3>动作详情</h3>
          <pre>{item.target || '—'}</pre>
        </section>
        <section>
          <div className="spread">
            <h3>原始审计记录 (JSON)</h3>
            <button type="button" className="m3-row-btn" onClick={copy} aria-live="polite">
              <Icon name="content_copy" />{copyState}
            </button>
          </div>
          <pre className="audit-json">{json}</pre>
        </section>
      </div>
    </Panel>
  )
}
