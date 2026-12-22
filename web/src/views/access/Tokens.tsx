import { useContext, useEffect, useState } from 'react'
import { useMobile, useRemote } from '../../api/hooks'
import { can } from '../../api/permissions'
import type { AccessList, Token, User } from '../../api/types'
import { AsyncState, Copy, Confirm, Empty, Panel, Secret } from '../../components/Common'
import { searchText, time, toggle } from '../../components/format'
import { Button, Icon } from '../../components/md'
import { AccessHeader, AccessNavigation } from './AccessNavigation'
import { notify, useProfile, useRevision } from '../../stores/app'
import { HostList, PermissionList } from './Scope'
import './mobile-access.css'
import './mobile-tokens.css'
import './desktop-tokens.css'
import { changeToken, TokenActions, TokenPager, type TokenAction } from './TokenToolbar'
import { TokenForm } from './TokenForm'

const statusMeta = {
  active: ['运行中', 'ok'],
  paused: ['已暂停', 'warn'],
  revoked: ['已吊销', 'err'],
  expired: ['已过期', 'neutral'],
}

function TokenId({ token }: { token: Token }) {
  const [showId, setShowId] = useState(false)
  return (
    <span className={`m3-key-pill${token.status === 'revoked' ? ' is-revoked' : ''}`}>
      <span className="token-id-text">
        {showId || token.id.length <= 12 ? token.id : `${token.id.slice(0, 8)}••${token.id.slice(-4)}`}
      </span>
      {token.id.length > 12 && (
        <button
          className="m3-key-pill-btn"
          aria-label={showId ? '隐藏 Token ID' : '显示完整 Token ID'}
          onClick={() => setShowId(!showId)}
        >
          <Icon name={showId ? 'visibility_off' : 'visibility'} />
        </button>
      )}
      <Copy value={token.id} label="复制 Token ID" />
    </span>
  )
}

function TokenCard({
  token,
  total,
  members,
  reload,
  selected,
  select,
}: {
  token: Token
  total: number
  members: User[]
  reload: () => void
  selected: boolean
  select: () => void
}) {
  const mobile = useMobile()
  const issuer = members.find((member) => member.id === token.issuerId)
  const owner = members.find((member) => member.id === token.ownerId)
  const [expanded, expand] = useState(false)
  const expiry = time(token.expiresAt).split(' ')[0].replaceAll('/', '-')
  const [confirm, setConfirm] = useState<TokenAction | null>(null)
  const [menu, open] = useState(false)
  const [label, tone] = statusMeta[token.status]
  const changeable = token.status === 'active' || token.status === 'paused'
  const operation = token.status === 'active' ? '暂停' : '恢复'
  async function change() {
    if (!confirm) return
    await changeToken(token.id, confirm)
    notify(`已${confirm} Token ${token.name}`)
    setConfirm(null)
    reload()
  }
  const detail = expanded && (
    <div className="stack">
      {mobile ? (
        <hr />
      ) : (
        <>
          <h3>{token.name}</h3>
          <div className="pills">
            <span className={`status-pill ${tone}`}>{label}</span>
            <span className="muted">负责人：{token.owner || '待认领'}</span>
          </div>
          <div className="inline">
            Token ID <TokenId token={token} />
          </div>
        </>
      )}
      <h4>
        主机名单 · {token.hostCount}
        {!mobile && ` / ${total}`} 台
      </h4>
      <p className="muted">授权仅限当前名单，新增主机需另行授权。</p>
      <HostList ids={token.serverIds ?? []} />
      <h4>操作权限 · {token.scopes?.length ?? 0} 项</h4>
      <PermissionList codes={token.scopes ?? []} />
      <dl className="info">
        <dt>到期时间</dt>
        <dd>{mobile ? expiry : time(token.expiresAt)}</dd>
        <dt>最近调用</dt>
        <dd>
          {token.lastUsedAt ? time(token.lastUsedAt, true) : '尚未使用'} · {token.useCount ?? 0} 次
        </dd>
        <dt>用途</dt>
        <dd>{token.purpose || '未填写'}</dd>
        <dt>关联任务</dt>
        <dd>{token.task || '未填写'}</dd>
        {owner && (
          <>
            <dt>负责人账号</dt>
            <dd>{owner.email}</dd>
          </>
        )}
        <dt>签发人</dt>
        <dd>{issuer?.name || token.issuerId || '—'}</dd>
        <dt>签发时间</dt>
        <dd>{time(token.createdAt)}</dd>
      </dl>
    </div>
  )
  const more = (
    <button
      className="m3-row-btn icon-only"
      aria-label="更多 Token 操作"
      title="更多操作"
      onClick={() => open(true)}
    >
      <Icon name="more_horiz" />
    </button>
  )
  const dim = token.status === 'revoked' ? 'is-revoked' : token.status === 'active' ? '' : 'is-dim'
  return (
    <>
      {mobile ? (
        <article className={`m3-kv-card m-token-card ${dim}`} aria-label={token.name}>
          <div className="m3-kv-row">
            <span className="m3-kv-k has-check">
              <md-checkbox
                className="m3-kv-check"
                checked={selected}
                aria-label={`选择 ${token.name}`}
                onChange={select}
              />
              <span>名称</span>
            </span>
            <span className="m3-kv-v">
              <span className="ellipsis">{token.name}</span>
            </span>
          </div>
          <div className="m3-kv-row">
            <span className="m3-kv-k">状态</span>
            <span className="m3-kv-v">
              <span className={`status-pill ${tone}`}>{label}</span>
              <span className={`status-pill ${token.ownerId ? 'primary' : 'neutral'}`}>
                {token.ownerId ? '团队' : '个人'}
              </span>
            </span>
          </div>
          <div className="m3-kv-row">
            <span className="m3-kv-k">负责人</span>
            <span className="m3-kv-v">
              <span className={token.owner ? 'ellipsis' : 'warning'}>{token.owner || '待认领'}</span>
            </span>
          </div>
          <div className="m3-kv-row">
            <span className="m3-kv-k">Token ID</span>
            <TokenId token={token} />
          </div>
          <div className="m3-kv-row">
            <span className="m3-kv-k">范围 / 到期</span>
            <span className="m3-kv-v">
              {token.hostCount} 台指定主机 · {expiry}
            </span>
          </div>
          {detail}
          <div className="m3-kv-foot">
            <button
              className="m3-row-btn"
              aria-label={expanded ? '收起明细' : '展开明细'}
              aria-expanded={expanded}
              onClick={() => expand(!expanded)}
            >
              <Icon name={expanded ? 'visibility_off' : 'visibility'} />
              {expanded ? '收起' : '详情'}
            </button>
            {changeable && (
              <>
                <button
                  className={`m3-row-btn ${token.status === 'active' ? 'warn' : 'ok'}`}
                  role="switch"
                  aria-checked={token.status === 'active'}
                  onClick={() => setConfirm(operation)}
                >
                  {operation}
                </button>
                {more}
              </>
            )}
          </div>
        </article>
      ) : (
        <tr
          className={`token-card ${dim}${selected ? ' is-selected' : ''}${expanded ? ' is-active-detail' : ''}`}
          aria-label={token.name}
          onClick={(event) => {
            if (!(event.target as Element).closest('button,md-checkbox,md-switch,.m3-key-pill')) expand(true)
          }}
        >
          <td className="col-check">
            <md-checkbox checked={selected} aria-label={`选择 ${token.name}`} onChange={select} />
          </td>
          <td>
            <div className="m3-cell-primary">
              <span className="ellipsis" title={token.name}>
                {token.name}
              </span>
              <span className={`status-pill ${token.ownerId ? 'primary' : 'neutral'}`}>
                {token.ownerId ? '团队' : '个人'}
              </span>
            </div>
            <div className="m3-cell-sub" title={token.task}>
              {token.task || '—'}
            </div>
          </td>
          <td>
            <span className={`status-pill ${tone}`}>{label}</span>
          </td>
          <td>
            {token.owner ? (
              <button
                type="button"
                className="inline-owner-link"
                title={`查看令牌归属：${token.owner}`}
                onClick={() => expand(true)}
              >
                <Icon name="person" />
                <span className="ellipsis">{token.owner}</span>
              </button>
            ) : (
              <span className="status-pill warn">待认领</span>
            )}
          </td>
          <td>
            <TokenId token={token} />
          </td>
          <td>
            <div className="token-scope">
              <span
                className="status-pill neutral"
                title={`授权 ${token.hostCount} / ${total} 台，不含今后新增主机`}
              >
                {token.hostCount} 台
              </span>
              <span className="mono" title={token.scopes?.join(', ')}>
                {token.scopes?.length ?? 0} 项
              </span>
            </div>
          </td>
          <td>
            <div className="token-usage">
              {token.lastUsedAt ? time(token.lastUsedAt, true) : '尚未使用'}{' '}
              <span className="m3-cell-sub mono">· {token.useCount ?? 0}次</span>
            </div>
            <div className="m3-cell-sub mono" title={time(token.expiresAt)}>
              {expiry}
            </div>
          </td>
          <td className="col-actions">
            <div key={token.status} className="m3-row-actions">
              <button className="m3-row-btn" aria-label="展开明细" onClick={() => expand(true)}>
                详情
              </button>
              {changeable ? (
                <>
                  <md-switch
                    className="m3-row-switch"
                    aria-label={`${operation}令牌`}
                    selected={token.status === 'active'}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault()
                        setConfirm(operation)
                      }
                    }}
                    onClick={(event) => {
                      // Do not flip the native switch until the change is confirmed and saved.
                      event.preventDefault()
                      setConfirm(operation)
                    }}
                  />
                  {more}
                </>
              ) : (
                <span className="subtle">—</span>
              )}
            </div>
          </td>
        </tr>
      )}
      {!mobile && expanded && (
        <Panel title="令牌详情" onClose={() => expand(false)}>
          <div className="panel-body">{detail}</div>
        </Panel>
      )}
      {menu && (
        <Panel kind="dialog" title={token.name} onClose={() => open(false)}>
          <div className="panel-body">
            <button
              className="list-action"
              onClick={() => {
                expand(true)
                open(false)
              }}
            >
              <Icon name="fact_check" />
              查看授权名单
            </button>
            <button
              className="list-action critical"
              onClick={() => {
                setConfirm('永久吊销')
                open(false)
              }}
            >
              <Icon name="key_off" />
              永久吊销
            </button>
          </div>
        </Panel>
      )}
      {confirm && (
        <Confirm
          title={`${confirm} Token`}
          confirm={`确认${confirm}`}
          onClose={() => setConfirm(null)}
          onConfirm={change}
          danger={confirm === '永久吊销'}
        >
          <h3>
            {token.name} · {token.owner?.trim() || '待认领'}
          </h3>
          <p>
            {token.purpose} · {token.task || '未关联任务'}
          </p>
          <p>
            {confirm === '永久吊销'
              ? '凭据将永久失效，关联任务需要重新签发 Token。'
              : confirm === '暂停'
                ? '关联任务将暂时失去访问权限，稍后可恢复。'
                : '关联任务可按下列授权重新访问。'}
          </p>
          <HostList ids={token.serverIds ?? []} />
          <PermissionList codes={token.scopes ?? []} />
        </Confirm>
      )}
    </>
  )
}

export function Tokens({ desktopQuery, clearSearch }: { desktopQuery: string; clearSearch: () => void }) {
  const mobile = useMobile()
  const { user } = useProfile()
  const sheet = useContext(AccessNavigation)
  const revision = useRevision()
  const tokens = useRemote<AccessList<Token>>(can(user, 'token:manage') ? '/tokens' : null, revision)
  const team = useRemote<AccessList<User>>(can(user, 'team:admin') ? '/members' : null, revision)
  const members = team.data?.items ?? [user]
  const [status, setStatus] = useState('')
  const [toolsOpen, setToolsOpen] = useState(false)
  const [usage, setUsage] = useState('')
  const [search, setSearch] = useState('')
  const [draft, setDraft] = useState('')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(10)
  const [selected, setSelected] = useState<string[]>([])
  const [compact, setCompact] = useState(() => {
    try {
      return localStorage.getItem('cvu_mgmt_compact') === '1'
    } catch {
      return false
    }
  })
  const query = search || desktopQuery
  useEffect(() => {
    setPage(1)
    setSelected([])
  }, [status, usage, query, mobile])
  const activeFilters = [status, usage, query.trim()].filter(Boolean).length
  const [creating, create] = useState(false)
  const [secret, setSecret] = useState('')
  const all = tokens.data?.items ?? []
  const filtered = all.filter(
    (item) =>
      (!status || item.status === status) &&
      (!usage || (item.ownerId ? 'team' : 'personal') === usage) &&
      searchText(query, item.name, item.owner, item.purpose, item.task, item.id),
  )
  const size = mobile ? 10 : pageSize
  const pages = Math.max(1, Math.ceil(filtered.length / size))
  const current = Math.min(page, pages)
  const visible = filtered.slice((current - 1) * size, current * size)
  const selectedTokens = filtered.filter((item) => selected.includes(item.id))
  const checked = visible.filter((item) => selected.includes(item.id)).length
  function selectPage() {
    const ids = visible.map((token) => token.id)
    const otherPages = selected.filter((id) => !ids.includes(id))
    setSelected(checked === ids.length ? otherPages : [...otherPages, ...ids])
  }
  function resetFilters() {
    setStatus('')
    setUsage('')
    setSearch('')
    setDraft('')
    setPage(1)
    setSelected([])
    clearSearch()
  }
  function saved(value: string) {
    create(false)
    resetFilters()
    setSecret(value)
    tokens.reload()
  }
  if (!can(user, 'token:manage')) return <Empty icon="lock" title="没有令牌管理权限" />
  const summary = Object.entries(statusMeta).map(([key, [label, tone]]) => {
    const count = all.filter((item) => item.status === key).length
    if (key === 'expired' && !count && status !== key) return null
    return (
      <button
        key={key}
        className={`m3-mgmt-summary-chip ${tone}${status === key ? ' active' : ''}`}
        aria-pressed={status === key}
        onClick={() => setStatus(status === key ? '' : key)}
      >
        {key === 'active' ? '运行' : label.replace(/^已/, '')} {count}
      </button>
    )
  })
  const filterSelects = (
    <>
      <span className="m3-select-wrap">
        <select
          className="m3-tool-select"
          aria-label={mobile ? '状态' : '状态筛选'}
          value={status}
          onChange={(event) => {
            setStatus(event.target.value)
            setPage(1)
          }}
        >
          <option value="">全部状态</option>
          <option value="active">运行中</option>
          <option value="paused">已暂停</option>
          <option value="revoked">已吊销</option>
          <option value="expired">已过期</option>
        </select>
        <Icon name="expand_more" />
      </span>
      <span className="m3-select-wrap">
        <select
          className="m3-tool-select"
          aria-label={mobile ? '用途' : '用途筛选'}
          value={usage}
          onChange={(event) => {
            setUsage(event.target.value)
            setPage(1)
          }}
        >
          <option value="">全部用途</option>
          <option value="team">团队用途</option>
          <option value="personal">个人用途</option>
        </select>
        <Icon name="expand_more" />
      </span>
    </>
  )
  const submitQuery = (event: { preventDefault: () => void }) => {
    event.preventDefault()
    setSearch(draft.trim())
    setPage(1)
  }
  const filters = mobile ? (
    <div className="m3-m-tools-panel">
      <form id="token-query" className="m3-search-box" onSubmit={submitQuery}>
        <Icon name="search" />
        <input
          className="m3-tool-input"
          aria-label="搜索令牌"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="搜索名称、负责人、任务..."
          autoComplete="off"
        />
      </form>
      {filterSelects}
      <div className="m3-m-tools-grid">
        <button type="submit" form="token-query" className="m3-tool-btn primary sm">
          查询
        </button>
        <button type="button" className="m3-tool-btn outlined sm" onClick={resetFilters}>
          重置
        </button>
      </div>
      <TokenActions
        mobile
        selected={selectedTokens}
        create={() => create(true)}
        done={(remaining) => {
          setSelected(remaining)
          tokens.reload()
        }}
      />
    </div>
  ) : (
    <form className="m3-mgmt-toolbar-right" onSubmit={submitQuery}>
      <div className="m3-search-box">
        <Icon name="search" />
        <input
          className="m3-tool-input"
          aria-label="搜索令牌"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="名称 / 负责人 / ID"
          autoComplete="off"
        />
      </div>
      {filterSelects}
      <button type="submit" className="m3-tool-btn tonal">
        查询
      </button>
      <button type="button" className="m3-tool-btn outlined" onClick={resetFilters}>
        重置
      </button>
    </form>
  )
  const rows = visible.map((item) => (
    <TokenCard
      key={item.id}
      token={item}
      members={members}
      total={tokens.data!.totalHosts}
      reload={tokens.reload}
      selected={selected.includes(item.id)}
      select={() => setSelected(toggle(selected, item.id))}
    />
  ))
  return (
    <section
      className={mobile ? 'page access-page mobile-token-list' : 'token-list m3-mgmt-panel'}
      aria-label="令牌管理"
    >
      {mobile ? (
        <>
          <AccessHeader title={`令牌管理 (${filtered.length})`} />
          <div className={sheet ? 'm-acc-scroll' : 'm-sub-body'}>
            <div className="m3-m-mgmt-shell">
              <div className="m3-m-mgmt-head">
                <span className="m3-m-mgmt-title">
                  <Icon name="key" />
                  <span>令牌管理</span>
                </span>
                <div className="m3-m-summary-row">{summary}</div>
              </div>
              <button
                type="button"
                className="m3-m-tools-toggle"
                aria-expanded={toolsOpen}
                onClick={() => setToolsOpen(!toolsOpen)}
              >
                <Icon name={toolsOpen ? 'visibility_off' : 'visibility'} />
                <span>
                  {toolsOpen ? '隐藏操作项' : '显示操作项'}
                  {activeFilters ? `（${activeFilters}）` : ''}
                </span>
              </button>
              {toolsOpen && filters}
              <AsyncState value={tokens} />
              {tokens.data && !filtered.length && (
                <div className="m-empty-card">
                  <Icon name="key_off" />
                  <div className="m-empty-title">{all.length ? '暂无匹配的 API 令牌' : '暂无 Token'}</div>
                  {!!activeFilters && (
                    <Button onClick={resetFilters} variant="outline">
                      重置筛选
                    </Button>
                  )}
                </div>
              )}
              {rows}
              {!!visible.length && (
                <div className="m3-m-pager">
                  <button
                    className="m3-page-btn"
                    disabled={current <= 1}
                    aria-label="上一页"
                    onClick={() => setPage(current - 1)}
                  >
                    <Icon name="chevron_left" />
                  </button>
                  <span className="mono">
                    {current} / {pages}
                  </span>
                  <button
                    className="m3-page-btn"
                    disabled={current >= pages}
                    aria-label="下一页"
                    onClick={() => setPage(current + 1)}
                  >
                    <Icon name="chevron_right" />
                  </button>
                  <label className="m3-m-pager-jump">
                    跳至
                    <input
                      type="number"
                      min={1}
                      max={pages}
                      className="m3-m-pager-input"
                      aria-label="跳转页码"
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') event.currentTarget.blur()
                      }}
                      onBlur={({ currentTarget }) => {
                        if (currentTarget.value && currentTarget.validity.valid)
                          setPage(currentTarget.valueAsNumber)
                        currentTarget.value = ''
                      }}
                    />
                    页
                  </label>
                </div>
              )}
            </div>
          </div>
        </>
      ) : (
        <>
          <header className="m3-mgmt-head">
            <div className="m3-mgmt-head-left">
              <Icon name="key" />
              <h1 className="m3-mgmt-title">令牌管理</h1>
              <span className="m3-mgmt-count">{all.length}</span>
            </div>
            <div className="m3-mgmt-head-right">
              {summary}
              <button
                className={`m3-density-btn${compact ? ' active' : ''}`}
                aria-pressed={compact}
                title="切换列表密度"
                onClick={() => {
                  setCompact(!compact)
                  try {
                    localStorage.setItem('cvu_mgmt_compact', compact ? '0' : '1')
                  } catch {
                    /* session only */
                  }
                }}
              >
                <Icon name={compact ? 'density_small' : 'view_agenda'} />
                紧凑列表
              </button>
            </div>
          </header>
          <div className="m3-mgmt-toolbar">
            <TokenActions
              selected={selectedTokens}
              create={() => create(true)}
              done={(remaining) => {
                setSelected(remaining)
                tokens.reload()
              }}
            />
            {filters}
          </div>
          <AsyncState value={tokens} />
          {tokens.data && !filtered.length && (
            <div className="m3-table-empty">
              <Icon name="key_off" />
              <div>{all.length ? '暂无匹配的 API 令牌' : '暂无 Token'}</div>
              {!!activeFilters && (
                <Button onClick={resetFilters} variant="outline">
                  重置筛选
                </Button>
              )}
            </div>
          )}
          {tokens.data && (
            <>
              {!!visible.length && (
                <div className="m3-mgmt-table-wrap">
                  <table aria-label="API 令牌" className={`m3-mgmt-table${compact ? ' is-compact' : ''}`}>
                    <thead>
                      <tr>
                        <th className="col-check">
                          <md-checkbox
                            checked={checked === visible.length}
                            indeterminate={checked > 0 && checked < visible.length}
                            aria-label="全选令牌"
                            onChange={selectPage}
                          />
                        </th>
                        <th>名称</th>
                        <th>状态</th>
                        <th>负责人</th>
                        <th title="密钥仅在签发时显示一次，此处为令牌标识">Token ID</th>
                        <th>范围 / 权限</th>
                        <th>调用 / 到期</th>
                        <th className="col-actions">操作</th>
                      </tr>
                    </thead>
                    <tbody>{rows}</tbody>
                  </table>
                </div>
              )}
              <TokenPager
                current={current}
                total={filtered.length}
                size={size}
                selected={selectedTokens.length}
                go={setPage}
                resize={(value) => {
                  setPageSize(value)
                  setPage(1)
                }}
              />
            </>
          )}
        </>
      )}
      {creating && <TokenForm members={members} onClose={() => create(false)} saved={saved} />}
      {secret && (
        <Panel title="Token 签发成功" kind="dialog" onClose={() => setSecret('')}>
          <div className="panel-body stack">
            <p>密钥仅展示一次，请立即复制并妥善保存。</p>
            <Secret value={secret} label="复制 Token" />
          </div>
          <footer className="actions">
            <Button variant="primary" onClick={() => setSecret('')}>
              已保存，关闭
            </Button>
          </footer>
        </Panel>
      )}
    </section>
  )
}
