import { useState } from 'react'
import { segment, send } from '../../../api/client'
import { useAction } from '../../../api/hooks'
import type { Server } from '../../../api/types'
import { ErrorText, Panel } from '../../../components/Common'
import { Button, Field, Icon, Select, Submit } from '../../../components/md'
import { notify } from '../../../stores/app'
import { modules } from '../data'

interface Props {
  hosts: Server[]
  kind: 'containers' | 'networks' | 'volumes'
  onClose: () => void
  saved: () => void
}
export function CreateResource({ hosts, kind, onClose, saved }: Props) {
  const container = kind === 'containers'
  const [server, select] = useState(hosts[0].id)
  const action = useAction()
  const examples = { containers: 'dns-go', networks: 'app_mesh_net', volumes: 'app_data_vol' }
  const title = container ? '创建新 Docker 容器' : `新建${modules[kind]}`
  async function submit(form: HTMLFormElement) {
    const data = Object.fromEntries(new FormData(form))
    if (!hosts.some((host) => host.id === server)) throw new Error('目标主机已离线，请重新选择')
    await send(`/docker/${segment(server)}/action`, { ...data, kind, action: 'create' })
    notify(`${modules[kind]}已创建`)
    saved()
  }
  return (
    <Panel
      icon={container ? 'deployed_code' : kind === 'networks' ? 'lan' : 'storage'}
      subtitle={container ? '选择目标宿主机并配置镜像、端口映射与重启策略' : undefined}
      title={title}
      busy={action.busy}
      onClose={onClose}
      className="dk-creation"
    >
      <form
        className="panel-form"
        onSubmit={(event) => {
          event.preventDefault()
          const form = event.currentTarget
          void action.run(() => submit(form))
        }}
      >
        <div className="panel-body stack">
          <section className="cf-section">
            <div className="cf-section-head">
              <Icon name="dns" />
              {container ? '部署目标与镜像' : '部署目标'}
            </div>
            <Select label="目标主机" value={server} onValue={select} required>
              {hosts.map((host) => (
                <option value={host.id} key={host.id}>
                  {host.name} ({host.ip})
                </option>
              ))}
            </Select>
            <Field
              label={`${modules[kind]}名称`}
              name="id"
              required
              placeholder={`如：${examples[kind]}`}
              pattern="[a-zA-Z0-9][a-zA-Z0-9_.\-]{0,127}"
            />
            {container && <Field label="镜像名称" name="image" required placeholder="如：nginx:alpine" />}
            {kind === 'networks' && (
              <dl className="cf-grid-2 dk-network-allocation" aria-label="桥接网络地址分配方式">
                <div><dt>子网网段</dt><dd>Docker 自动分配</dd></div>
                <div><dt>默认网关</dt><dd>由 Docker 设置</dd></div>
              </dl>
            )}
          </section>
          {container && (
            <section className="cf-section">
              <div className="cf-section-head">
                <Icon name="settings_ethernet" />
                网络与重启策略
              </div>
              <div className="cf-grid-2">
                <Field label="端口映射" name="ports" placeholder="8080:80" />
                <Field label="所属分组" name="project" placeholder="自定义" />
              </div>
              <Select label="重启策略" name="restart" defaultValue="unless-stopped">
                <option value="unless-stopped">手动停止后不重启</option>
                <option value="always">始终重启</option>
                <option value="no">不自动重启</option>
              </Select>
            </section>
          )}
          <ErrorText text={action.error} />
        </div>
        <footer className="actions">
          <Button variant="text" onClick={onClose} disabled={action.busy}>
            取消
          </Button>
          <Submit busy={action.busy}>{container ? '创建并启动' : title}</Submit>
        </footer>
      </form>
    </Panel>
  )
}
