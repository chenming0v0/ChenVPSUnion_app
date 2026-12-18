import { useState } from 'react'
import { can } from '../../api/permissions'
import type { Container, Server } from '../../api/types'
import { Chip, Copy, Empty, Panel, Secret } from '../../components/Common'
import { bytes, percent, time } from '../../components/format'
import { Button, Icon, Select } from '../../components/md'
import { useProfile } from '../../stores/app'
import { openTab } from '../../stores/terminal'
import { states } from './data'
import { Logs } from './Logs'

export function ContainerStatus({ item }: { item: Container }) {
  const state = states[item.status]
  return (
    <span className={`status-pill ${state.tone}`}>
      {state.label}
      {item.status === 'exited' && ` · 退出码 ${item.exitCode}`}
    </span>
  )
}
export function Usage({ item }: { item: Container }) {
  const cpu = item.status === 'running' ? item.cpu : undefined
  const mem = item.status === 'running' ? item.mem : undefined
  const ratio = mem != null && item.memLimit ? (mem / item.memLimit) * 100 : undefined
  return (
    <div className="container-usage">
      <div>
        <div className="spread">
          <span>CPU</span>
          <b>{percent(cpu)}</b>
        </div>
        <div className="bar">{cpu != null && <span style={{ width: `${Math.min(cpu, 100)}%` }} />}</div>
      </div>
      <div>
        <div className="spread">
          <span>内存</span>
          <b>{bytes(mem)}</b>
        </div>
        <div className="bar">{ratio != null && <span style={{ width: `${Math.min(ratio, 100)}%` }} />}</div>
      </div>
    </div>
  )
}
function Environment({ item }: { item: Container }) {
  const [value, select] = useState<string>()
  return (
    <>
      <h3>环境变量 · {item.env?.length ?? 0}</h3>
      <div className="env-list">
        {item.env?.map((entry, index) => (
          <button className="list-action" key={index} onClick={() => select(entry)}>
            <code className="grow ellipsis">{entry}</code>
            <Icon name="open_in_full" />
          </button>
        ))}
      </div>
      <h3>挂载卷 · {item.mounts?.length ?? 0}</h3>
      {item.mounts?.map((mount, index) => (
        <div className="inline card" key={index}>
          <code className="grow break">
            {mount.source} → {mount.destination}
          </code>
          <span className={`status-pill ${mount.rw ? 'warn' : 'ok'}`}>{mount.rw ? 'rw · 读写' : 'ro · 只读'}</span>
        </div>
      ))}
      {value != null && (
        <Panel title="环境变量" kind="dialog" onClose={() => select(undefined)}>
          <div className="panel-body">
            <Secret value={value} label="复制完整环境变量" />
          </div>
        </Panel>
      )}
    </>
  )
}
export function ContainerDetail({ item, host, onClose }: { item: Container; host: Server; onClose: () => void }) {
  const { user } = useProfile()
  const [view, select] = useState('概览与资源')
  const [shell, setShell] = useState('/bin/sh')
  return (
    <Panel title={item.name} onClose={onClose}>
      <div className="panel-body stack">
        <div className="spread">
          <span className="break">{host.name}</span>
          <ContainerStatus item={item} />
        </div>
        <div className="pills">
          {['概览与资源', 'Exec', '实时日志', '环境与挂载'].map((name) => (
            <Chip key={name} active={view === name} onClick={() => select(name)}>
              {name}
            </Chip>
          ))}
        </div>
        {view === '概览与资源' && (
          <>
            <section className="card stack">
              <h3>实时资源</h3>
              <Usage item={item} />
              {!!item.memLimit && <small className="subtle">内存上限 {bytes(item.memLimit)}</small>}
              <h3>端口映射</h3>
              {item.ports?.length ? (
                item.ports.map((port, index) => (
                  <div className="inline" key={index}>
                    <code className="grow break">{port}</code>
                    <Copy value={port} label="复制端口" />
                  </div>
                ))
              ) : (
                <p className="muted">无端口映射</p>
              )}
            </section>
            <dl className="info">
              <dt>容器 ID</dt>
              <dd className="mono">{item.id}</dd>
              <dt>镜像</dt>
              <dd className="mono">{item.image}</dd>
              <dt>所属主机</dt>
              <dd>
                {host.name} · {host.ip}
              </dd>
              <dt>创建时间</dt>
              <dd>{time(item.createdAt)}</dd>
            </dl>
          </>
        )}
        {view === '实时日志' && <Logs item={item} />}
        {view === 'Exec' &&
          (can(user, 'docker:all') ? (
            <>
              <Select label="容器 Shell" value={shell} onValue={setShell}>
                <option>/bin/sh</option>
                <option>/bin/bash</option>
              </Select>
              <Button
                variant="primary"
                icon="terminal"
                disabled={item.status !== 'running'}
                onClick={() => openTab(host, item, shell)}
              >
                打开容器终端
              </Button>
              {item.status !== 'running' && <p className="muted">容器运行后可连接终端。</p>}
            </>
          ) : (
            <Empty icon="lock" title="当前账号没有终端权限" />
          ))}
        {view === '环境与挂载' && <Environment item={item} />}
      </div>
    </Panel>
  )
}
