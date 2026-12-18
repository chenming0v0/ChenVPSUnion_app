import { useState } from 'react'
import { query } from '../../api/client'
import { useMobile, useRemote } from '../../api/hooks'
import type { AuditEntry } from '../../api/types'
import { AsyncState, Empty, PageTitle } from '../../components/Common'
import { searchText, time } from '../../components/format'
import { Button, Field, Icon, Select } from '../../components/md'
import { navigate, useRevision, useServers } from '../../stores/app'

const actionNames: Record<string, string> = {
  'setup.init': '创建所有者账号', 'auth.login': '登录', 'auth.failed': '登录失败',
  'member.create': '创建成员账号', 'member.remove': '移除成员',
  'member.update.active': '更新成员权限或恢复访问', 'member.update.paused': '暂停成员访问',
  'token.issue': '签发 Token', 'token.active': '恢复 Token', 'token.paused': '暂停 Token',
  'token.revoked': '永久吊销 Token', 'note.create': '写备忘', 'note.update': '更新备忘',
  'note.delete': '删除备忘', 'server.add': '接入主机', 'server.remove': '移除主机',
  'agent.enroll': '注册探针', 'agent.reset': '轮换注册凭据', 'session.revoke': '撤销会话',
  'totp.enable': '启用两步验证', 'totp.disable': '关闭两步验证', 'ssh.connect': '连接 SSH',
  'group.create': '创建工作组', 'registry.add': '添加仓库', 'registry.remove': '移除仓库',
}

export function Audit({ serverId }: { serverId?: string }) {
  const mobile = useMobile()
  const hosts = useServers()
  const [host, choose] = useState(serverId ?? '')
  const [search, setSearch] = useState('')
  const result = useRemote<AuditEntry[]>(`/audit?${query({ serverId: host })}`, useRevision())
  const list = (result.data ?? []).filter((item) =>
    searchText(search, item.actor, item.action, actionNames[item.action], item.target, item.ip),
  )
  return (
    <section className={serverId ? 'stack' : 'page'}>
      {serverId ? (
        <h3>主机操作日志</h3>
      ) : (
        <PageTitle title="操作日志" back={mobile ? () => navigate('more') : undefined}>
          <Button icon="refresh" onClick={result.reload}>
            刷新
          </Button>
        </PageTitle>
      )}
      <div className={serverId ? 'stack' : 'fields'}>
        <Field
          type="search"
          label="搜索日志"
          placeholder="操作人、操作、对象或 IP"
          value={search}
          onValue={setSearch}
        />
        {!serverId && (
          <Select label="主机范围" value={host} onValue={choose}>
            <option value="">全部操作</option>
            {hosts.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </Select>
        )}
      </div>
      <AsyncState value={result} />
      {!result.error && !result.loading && !list.length && <Empty title="暂无匹配的操作记录" icon="history" />}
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
