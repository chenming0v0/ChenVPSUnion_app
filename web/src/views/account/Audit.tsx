import { useState } from 'react'
import { query } from '../../api/client'
import { useMobile, useRemote } from '../../api/hooks'
import type { AuditEntry } from '../../api/types'
import { AsyncState, Empty, PageTitle } from '../../components/Common'
import { searchText, time } from '../../components/format'
import { Button, Field, Icon } from '../../components/md'
import { navigate, useRevision, useServers } from '../../stores/app'

const actionNames: Record<string, string> = {
  'setup.init': '创建所有者账号',
  'auth.login': '登录',
  'auth.failed': '登录失败',
  'member.create': '创建成员账号',
  'member.remove': '移除成员',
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
  'ssh.connect': '连接 SSH',
  'group.create': '创建工作组',
  'registry.add': '添加仓库',
  'registry.remove': '移除仓库',
}

export function Audit({ serverId, desktopQuery = '' }: { serverId?: string; desktopQuery?: string }) {
  const mobile = useMobile()
  const hosts = useServers()
  const [host, choose] = useState(serverId ?? '')
  const [kind, change] = useState('全部')
  const [search, setSearch] = useState('')
  const result = useRemote<AuditEntry[]>(`/audit?${query({ serverId: host })}`, useRevision())
  const list = (result.data ?? []).filter((item) =>
    searchText(
      serverId ? search : desktopQuery,
      item.actor,
      item.action,
      actionNames[item.action],
      item.target,
      item.ip,
    ),
  )
  if (!serverId && mobile)
    return (
      <section className="mobile-audit">
        <header className="spread">
          <Button variant="text" icon="arrow_back" onClick={() => navigate('more')}>
            返回
          </Button>
          <strong>操作日志</strong>
          <span className="status-pill primary">{list.length}</span>
        </header>
        <AsyncState value={result} />
        <div className="m-list-card">
          <md-list>
            {list.map((item) => {
              const failed =
                item.action.endsWith('.failed') ||
                item.action.includes('失败') ||
                /ETIMEDOUT|ECONNREFUSED/.test(item.target)
              const status = failed ? '失败' : item.action.endsWith('.request') ? '已请求' : '成功'
              return (
                <md-list-item
                  type="button"
                  key={item.id}
                  onClick={() => change(kind === item.id ? '' : item.id)}
                >
                  <div slot="headline">
                    {actionNames[item.action] ?? item.action} ·{' '}
                    <span className={failed ? 'critical' : 'success'}>{status}</span>
                  </div>
                  <div slot="supporting-text">
                    {item.target} ({hosts.find((h) => h.id === item.serverId)?.name || '全集群'} ·{' '}
                    {time(item.createdAt, true).slice(-8, -3)})
                    {kind === item.id && (
                      <p>
                        {item.actor} · {item.ip} · {time(item.createdAt)}
                      </p>
                    )}
                  </div>
                </md-list-item>
              )
            })}
          </md-list>
        </div>
        {!list.length && !result.loading && <Empty title="暂无匹配的操作记录" icon="history" />}
        <div className="row">
          <select aria-label="主机范围" value={host} onChange={(e) => choose(e.target.value)}>
            <option value="">全部操作</option>
            {hosts.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
          <Button variant="text" icon="refresh" onClick={result.reload}>
            刷新
          </Button>
        </div>
      </section>
    )
  if (!serverId) {
    const failed = (item: AuditEntry) => item.action.endsWith('.failed') || item.action.includes('失败')
    const token = (item: AuditEntry) => item.actor.includes('Token ')
    const apk = (item: AuditEntry) => item.actor.includes('(APK)')
    const filtered = list.filter(
      (item) =>
        kind === '全部' ||
        (kind === '失败与告警' ? failed(item) : kind === 'API Token 调用' ? token(item) : apk(item)),
    )
    return (
      <section className="page audit-page">
        <PageTitle title="操作日志" subtitle="全量记录每次容器启停、Bash 执行、Token API 与备忘修改" />
        <div className="row">
          {['全部', 'API Token 调用', '手机 APK 操作', '失败与告警'].map((label) => (
            <button
              key={label}
              className="audit-filter"
              aria-pressed={kind === label}
              onClick={() => change(label)}
            >
              {kind === label && <Icon name="check" />}
              {label === '全部' ? `全部 (${list.length})` : label}
            </button>
          ))}
          <select aria-label="主机范围" value={host} onChange={(event) => choose(event.target.value)}>
            <option value="">全部主机</option>
            {hosts.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
          <Button icon="refresh" variant="text" onClick={result.reload}>
            刷新
          </Button>
        </div>
        <AsyncState value={result} />
        <div className="table-card">
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  {['时间', '操作来源 / IP', '目标主机', '动作与详情', '结果'].map((label) => (
                    <th key={label}>{label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filtered.map((item) => {
                  const date = new Date(item.createdAt)
                  const valid = Number.isFinite(date.getTime())
                  const pending = item.action.endsWith('.request')
                  return (
                    <tr key={item.id}>
                      <td className="mono">
                        <div>
                          {valid
                            ? date.toLocaleDateString('en-US', {
                                year: 'numeric',
                                month: 'short',
                                day: 'numeric',
                              })
                            : '—'}
                        </div>
                        <div className="subtle">
                          {valid ? date.toLocaleTimeString('zh-CN', { hour12: false }) : ''}
                        </div>
                      </td>
                      <td>
                        <div className="inline">
                          <span className="avatar-circle">
                            <Icon name={token(item) ? 'key' : apk(item) ? 'smartphone' : 'computer'} />
                          </span>
                          <div>
                            <strong>{item.actor}</strong>
                            <div className="mono subtle">{item.ip}</div>
                          </div>
                        </div>
                      </td>
                      <td>
                        <span className="status-pill neutral">
                          {hosts.find((h) => h.id === item.serverId)?.name || item.serverId || '全集群'}
                        </span>
                      </td>
                      <td>
                        <strong>{actionNames[item.action] ?? item.action}</strong>
                        <div className="muted">{item.target}</div>
                      </td>
                      <td>
                        <span className={`status-pill ${failed(item) ? 'err' : pending ? 'neutral' : 'ok'}`}>
                          {failed(item) ? '失败' : pending ? '已请求' : '成功'}
                        </span>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          {!filtered.length && !result.loading && <Empty title="暂无匹配的操作记录" icon="history" />}
        </div>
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
