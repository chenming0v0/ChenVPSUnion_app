import { useState } from 'react'
import { segment, send } from '../../api/client'
import { useMobile, useRemote } from '../../api/hooks'
import { can } from '../../api/permissions'
import type { AccessList, Token, User } from '../../api/types'
import { AsyncState, Copy, Confirm, Empty, PageTitle, Panel, Secret } from '../../components/Common'
import { searchText, time } from '../../components/format'
import { Button, Icon, IconButton, Toggle } from '../../components/md'
import { navigate, notify, useProfile, useRevision, useServers } from '../../stores/app'
import { HostList, PermissionList } from './Scope'
import './mobile-access.css'
import { TokenForm } from './TokenForm'

const statusMeta = {
  active: ['使用中', 'ok'],
  paused: ['已暂停', 'warn'],
  revoked: ['已吊销', 'err'],
  expired: ['已过期', 'neutral'],
}
function TokenCard({
  token,
  total,
  members,
  reload,
}: {
  token: Token
  total: number
  members: User[]
  reload: () => void
}) {
  const mobile = useMobile()
  const servers = useServers()
  const issuer = members.find((member) => member.id === token.issuerId)
  const owner = members.find((member) => member.id === token.ownerId)
  const [expanded, expand] = useState(false)
  const [confirm, setConfirm] = useState<'暂停' | '恢复' | '永久吊销' | null>(null)
  const [menu, open] = useState(false)
  const [label, tone] = statusMeta[token.status]
  const changeable = token.status === 'active' || token.status === 'paused'
  const operation = token.status === 'active' ? '暂停' : '恢复'
  async function change() {
    const path = `/tokens/${segment(token.id)}`
    if (confirm === '永久吊销') await send(path, {}, 'DELETE')
    else await send(path, { status: confirm === '暂停' ? 'paused' : 'active' }, 'PATCH')
    notify(`已${confirm} Token ${token.name}`)
    setConfirm(null)
    reload()
  }
  return (
    <article
      className={
        mobile
          ? `m-acc-sub-card m-token-card ${token.status === 'paused' ? 'is-suspended' : token.status === 'revoked' ? 'is-revoked' : ''}`
          : `surface-card token-card is-${token.status}`
      }
      aria-label={token.name}
    >
      {!mobile ? (
        <>
          <div className="token-heading">
            <div className="grow">
              <div className="pills">
                <span className="access-name">{token.name}</span>
                <span className={`status-pill tiny ${tone}`}>{label}</span>
                <span className={`status-pill tiny ${token.ownerId ? 'primary' : 'neutral'}`}>
                  {token.ownerId ? '团队用途' : '个人用途'}
                </span>
              </div>
              <div className="access-caption">
                负责人：
                <span className="inline-owner-link">
                  <Icon name="person" />
                  {token.owner || '待认领'}
                </span>
              </div>
              <div className="access-caption">
                关联任务：{token.task || '未填写'} · {token.purpose}
              </div>
              <div className="access-caption">
                最近使用 {token.lastUsedAt ? time(token.lastUsedAt, true) : '尚未使用'} ·{' '}
                {token.useCount ?? 0} 次 · 到期于 {time(token.expiresAt).split(' ')[0]}
              </div>
            </div>
            {changeable && (
              <div className="token-card-controls">
                <Toggle
                  label={operation}
                  checked={token.status === 'active'}
                  onChange={() => setConfirm(operation)}
                />
                <IconButton icon="more_horiz" label="更多 Token 操作" onClick={() => open(true)} />
              </div>
            )}
          </div>
          <div className="token-reference">
            <span className="mono ellipsis" title="Token ID">
              {token.id}
            </span>
            <Copy value={token.id} label="复制 Token ID" />
          </div>
          <div>
            <div className="access-label">
              授权主机范围（{token.hostCount} / {total} 台）
              <button
                className="inline-text-action"
                aria-label={expanded ? '收起明细' : '展开明细'}
                onClick={() => expand(!expanded)}
              >
                {expanded ? '收起明细' : `查看全部 ${token.hostCount} 台名单`}
                <Icon name={expanded ? 'expand_less' : 'expand_more'} />
              </button>
            </div>
            <div className="pills">
              <span className="status-pill primary">指定 {token.hostCount} 台主机</span>
              <span className="access-caption">指定名单 · 不包含今后新增的主机</span>
            </div>
            <div className="pills" style={{ marginTop: 6 }}>
              {(token.serverIds ?? []).slice(0, 4).map((id) => (
                <span className="status-pill neutral" key={id}>
                  {servers.find((h) => h.id === id)?.name ?? id}
                </span>
              ))}
            </div>
          </div>
          <div>
            <div className="access-label">权限范围 (Scopes)</div>
            <div className="pills">
              {(token.scopes ?? []).map((code) => (
                <span
                  key={code}
                  className={`status-pill mono ${code.endsWith(':read') ? 'neutral' : 'warn'}`}
                >
                  {code}
                </span>
              ))}
            </div>
          </div>
        </>
      ) : (
        <>
          <div className="m-token-head">
            <div className="grow">
              <div className="pills">
                <strong>{token.name}</strong>
                <span className={`status-pill ${tone}`}>{label}</span>
                <span className="status-pill primary">{token.ownerId ? '团队用途' : '个人用途'}</span>
              </div>
              <p>
                负责人：<strong>{token.owner || '待认领'}</strong>
              </p>
              <dl>
                <dt>最近调用</dt>
                <dd>{token.lastUsedAt ? time(token.lastUsedAt, true) : '尚未使用'} · </dd>
                <dt>到期时间</dt>
                <dd>{time(token.expiresAt).split(' ')[0]}</dd>
              </dl>
            </div>
            {changeable && (
              <md-switch
                aria-label={operation}
                selected={token.status === 'active'}
                onChange={(e) => {
                  ;(e.currentTarget as HTMLElement & { selected: boolean }).selected =
                    token.status === 'active'
                  setConfirm(operation)
                }}
              />
            )}
          </div>
          <div className="m-token-task">
            {token.task ? `关联任务：${token.task}` : token.purpose || '未填写用途'}
          </div>
          <div className="m-acc-perm-row">
            <button
              className="m-acc-perm-chip host"
              aria-label={expanded ? '收起明细' : '展开明细'}
              onClick={() => expand(!expanded)}
            >
              指定 {token.hostCount} 台主机
              <Icon name={expanded ? 'expand_less' : 'expand_more'} />
            </button>
            {(token.scopes ?? []).map((code) => (
              <span className="m-acc-perm-chip mono" key={code}>
                {code}
              </span>
            ))}
          </div>
          <div className="m-token-id">
            <span className="mono ellipsis">{token.id}</span>
            <Copy value={token.id} label="复制 Token ID" />
          </div>
        </>
      )}
      {expanded && (
        <div className="stack">
          <hr />
          <h4>主机名单 · {token.hostCount} 台</h4>
          <p className="muted">授权仅限当前名单，新增主机需另行授权。</p>
          <HostList ids={token.serverIds ?? []} />
          <h4>操作权限 · {token.scopes?.length ?? 0} 项</h4>
          <PermissionList codes={token.scopes ?? []} />
          <dl className="info">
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
      )}
      {mobile && (
        <div className="m-acc-sub-foot">
          <button className="m-acc-mini-btn" onClick={() => expand(!expanded)}>
            <Icon name="fact_check" />
            {expanded ? '收起授权详情' : '核对授权详情'}
          </button>
          {changeable && (
            <button className="m-acc-mini-btn danger" aria-label="更多 Token 操作" onClick={() => open(true)}>
              <Icon name="block" />
              更多操作
            </button>
          )}
        </div>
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
    </article>
  )
}
export function Tokens({ desktopQuery, clearSearch }: { desktopQuery: string; clearSearch: () => void }) {
  const mobile = useMobile()
  const { user } = useProfile()
  const revision = useRevision()
  const tokens = useRemote<AccessList<Token>>('/tokens', revision)
  const team = useRemote<AccessList<User>>(can(user, 'team:admin') ? '/members' : null, revision)
  const members = team.data?.items ?? [user]
  const [status, setStatus] = useState('')
  const query = desktopQuery
  const [creating, create] = useState(false)
  const [secret, setSecret] = useState('')
  const all = tokens.data?.items ?? []
  const filtered = all.filter(
    (item) =>
      (!status || item.status === status) &&
      searchText(query, item.name, item.owner, item.purpose, item.task),
  )
  function saved(value: string) {
    create(false)
    setStatus('')
    clearSearch()
    setSecret(value)
    tokens.reload()
  }
  return (
    <section className="page access-page">
      {mobile ? (
        <div className="m-sub-topbar">
          <md-icon-button type="button" aria-label="返回" onClick={() => navigate('more')}>
            <Icon name="arrow_back" />
          </md-icon-button>
          <span className="m-sub-title">
            API Tokens ({all.filter((item) => item.status === 'active').length} 运行中)
          </span>
          <button className="m-acc-sub-pill-btn" aria-label="签发新 Token" onClick={() => create(true)}>
            <Icon name="add" />
            签发
          </button>
        </div>
      ) : (
        <PageTitle
          title="API Token 权限管理"
          subtitle="明确归属负责人、关联任务与最小权限范围；暂停可恢复，永久吊销放入更多菜单并保留审计记录"
        >
          <Button icon="add" variant="primary" onClick={() => create(true)}>
            签发新 Token
          </Button>
        </PageTitle>
      )}
      {!mobile ? (
        <div className="cluster-status-bar">
          <button className={`cluster-stat-chip ${!status ? 'active' : ''}`} onClick={() => setStatus('')}>
            全部令牌 <strong className="mono">{all.length}</strong>
          </button>
          {Object.entries(statusMeta).map(([key, [label, tone]]) => {
            const count = all.filter((item) => item.status === key).length
            return key === 'expired' && !count && status !== key ? null : (
              <button
                key={key}
                className={`cluster-stat-chip is-${tone} ${key === status ? 'active' : ''}`}
                onClick={() => setStatus(key)}
              >
                <span className={`stat-dot ${tone}`} />
                {key === 'active' ? '运行中' : label}
                <strong className="mono">{count}</strong>
              </button>
            )
          })}
          <span className="cluster-stat-meta">
            当前集群全量主机：<strong className="mono">{tokens.data?.totalHosts}</strong> 台
          </span>
        </div>
      ) : (
        <div className="m-filter-strip">
          <button className={`m-stat-pill ${!status ? 'active' : ''}`} onClick={() => setStatus('')}>
            全部 {all.length}
          </button>
          {Object.entries(statusMeta).map(([key, [label, tone]]) => {
            const n = all.filter((item) => item.status === key).length
            return key === 'expired' && !n && status !== key ? null : (
              <button
                className={`m-stat-pill is-${tone} ${status === key ? 'active' : ''}`}
                key={key}
                onClick={() => setStatus(key)}
              >
                {key === 'active' ? '运行中' : label} {n}
              </button>
            )
          })}
        </div>
      )}
      <AsyncState value={tokens} />
      {tokens.data && !filtered.length && (
        <Empty icon="key" title={all.length ? '没有符合条件的 Token' : '暂无 Token'}>
          {!!all.length && (
            <Button
              onClick={() => {
                setStatus('')
                clearSearch()
              }}
            >
              重置筛选
            </Button>
          )}
        </Empty>
      )}
      <div className={mobile ? 'm-sub-body' : 'card-grid-2'}>
        {filtered.map((item) => (
          <TokenCard
            key={item.id}
            token={item}
            members={members}
            total={tokens.data!.totalHosts}
            reload={tokens.reload}
          />
        ))}
      </div>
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
