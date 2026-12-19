import { useState } from 'react'
import { segment, send } from '../../api/client'
import { useMobile, useRemote } from '../../api/hooks'
import { can } from '../../api/permissions'
import type { AccessList, Token, User } from '../../api/types'
import { AsyncState, Chip, Confirm, Empty, PageTitle, Panel, Secret } from '../../components/Common'
import { searchText, time } from '../../components/format'
import { Button, Icon, IconButton } from '../../components/md'
import { navigate, notify, useProfile, useRevision } from '../../stores/app'
import { HostList, PermissionList } from './Scope'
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
    <article className="card stack token-card" aria-label={token.name}>
      <div className="inline">
        <span className="access-icon">
          <Icon name="key" />
        </span>
        <div className="grow">
          <div className="pills">
            <h3>{token.name}</h3>
            <span className={`status-pill ${tone}`}>{label}</span>
          </div>
          <p className="muted">负责人 · {token.owner?.trim() || '待认领'}</p>
        </div>
        {changeable && <IconButton icon="more_horiz" label="更多 Token 操作" onClick={() => open(true)} />}
      </div>
      <dl className="info">
        <dt>用途</dt>
        <dd>{token.purpose}</dd>
        <dt>关联任务</dt>
        <dd>{token.task || '未填写'}</dd>
        <dt>授权主机</dt>
        <dd>
          {token.hostCount} / {total} 台
        </dd>
        <dt>到期时间</dt>
        <dd>{time(token.expiresAt)}</dd>
        <dt>最近使用</dt>
        <dd>
          {token.lastUsedAt ? time(token.lastUsedAt) : '尚未使用'} · {token.useCount ?? 0} 次
        </dd>
      </dl>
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
      <div className="spread">
        <Button variant="text" icon={expanded ? 'expand_less' : 'expand_more'} onClick={() => expand(!expanded)}>
          {expanded ? '收起明细' : '展开明细'}
        </Button>
        {changeable && (
          <Button
            variant="outline"
            icon={token.status === 'active' ? 'pause' : 'play_arrow'}
            onClick={() => setConfirm(operation)}
          >
            {operation}
          </Button>
        )}
      </div>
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
export function Tokens() {
  const mobile = useMobile()
  const { user } = useProfile()
  const revision = useRevision()
  const tokens = useRemote<AccessList<Token>>('/tokens', revision)
  const team = useRemote<AccessList<User>>(can(user, 'team:admin') ? '/members' : null, revision)
  const members = team.data?.items ?? [user]
  const [status, setStatus] = useState('')
  const [query, search] = useState('')
  const [creating, create] = useState(false)
  const [secret, setSecret] = useState('')
  const all = tokens.data?.items ?? []
  const filtered = all.filter(
    (item) =>
      (!status || item.status === status) && searchText(query, item.name, item.owner, item.purpose, item.task),
  )
  function saved(value: string) {
    create(false)
    setStatus('')
    search('')
    setSecret(value)
    tokens.reload()
  }
  return (
    <section className="page">
      <PageTitle
        title="Token & API"
        back={mobile ? () => navigate('more') : undefined}
        subtitle={tokens.data && `集群主机总数 ${tokens.data.totalHosts} 台`}
      >
        <Button icon="add" variant="primary" onClick={() => create(true)}>
          签发新 Token
        </Button>
      </PageTitle>
      <div className="scroll-row">
        <Chip active={!status} onClick={() => setStatus('')}>
          全部令牌 {all.length}
        </Chip>
        {Object.entries(statusMeta).map(([key, [label]]) => (
          <Chip key={key} active={key === status} onClick={() => setStatus(key)}>
            {label} {all.filter((item) => item.status === key).length}
          </Chip>
        ))}
      </div>
      <input
        type="search"
        aria-label="搜索 Token"
        value={query}
        onChange={(event) => search(event.target.value)}
        placeholder="搜索名称、负责人、用途、关联任务"
      />
      <AsyncState value={tokens} />
      {tokens.data && !filtered.length && (
        <Empty icon="key" title={all.length ? '没有符合条件的 Token' : '暂无 Token'}>
          {!!all.length && (
            <Button
              onClick={() => {
                setStatus('')
                search('')
              }}
            >
              重置筛选
            </Button>
          )}
        </Empty>
      )}
      <div className="card-grid">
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
