import { useState } from 'react'
import { message, segment, send } from '../../../api/client'
import { can } from '../../../api/permissions'
import type { DockerInfo, Server } from '../../../api/types'
import { Confirm, Copy, Panel, Tag } from '../../../components/Common'
import { toggle } from '../../../components/format'
import { Button, Submit } from '../../../components/md'
import { notify, useApp, useProfile } from '../../../stores/app'
import './mirrors.css'

interface Props {
  rows: { host: Server; data?: DockerInfo }[]
  close: () => void
  reload: () => void
}

function validMirror(address: string) {
  if (!/^https:\/\/[^/\s]/i.test(address) || !URL.canParse(address)) return false
  const url = new URL(address)
  return url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash
}

export function BatchMirrors({ rows, close, reload }: Props) {
  const { user } = useProfile()
  const [selected, select] = useState<string[]>([])
  const [draft, edit] = useState('')
  const [clear, setClear] = useState(false)
  const [review, confirm] = useState(false)
  const [errors, report] = useState<string[]>([])
  const urls = clear ? [] : draft.split('\n').map((line) => line.trim()).filter(Boolean)
  const invalid = urls.find((address) => !validMirror(address))
  const preview = JSON.stringify({ 'registry-mirrors': urls }, null, 2)
  const targets = rows.filter(({ host }) => selected.includes(host.id))
  const ready = targets.length > 0 && (clear || (urls.length > 0 && !invalid))

  async function save() {
    if (!ready) throw new Error('请重新核对目标主机和加速地址')
    const failures: string[] = []
    const retry: string[] = []
    for (const { host } of targets) {
      const current = useApp.getState().profile?.user
      if (current?.id !== user.id || !can(current, 'docker:all')) return
      try {
        await send(`/docker/${segment(host.id)}/mirrors`, { draft: urls }, 'PUT')
      } catch (error) {
        failures.push(`${host.name} · ${message(error)}`)
        retry.push(host.id)
      }
    }
    reload()
    if (!failures.length) {
      notify(`已保存 ${targets.length} 台主机的草稿`)
      close()
      return
    }
    report(failures)
    select(retry)
    confirm(false)
  }

  return (
    <Panel title="批量配置加速源" className="dk-batch-mirrors" onClose={close}>
      <form className="panel-form" onSubmit={(event) => {
        event.preventDefault()
        if (ready) confirm(true)
      }}>
        <div className="panel-body stack">
          <section className="cf-section dk-mirror-targets">
            <h3>目标主机 · 已选 {targets.length} 台</h3>
            <label className="check">
              <input type="checkbox" checked={!!rows.length && targets.length === rows.length}
                onChange={(event) => select(event.target.checked ? rows.map(({ host }) => host.id) : [])} />
              全选当前 {rows.length} 台在线主机
            </label>
            <div className="dk-mirror-hosts">
              {rows.map(({ host, data }) => {
                const mirrors = data?.settings.registryMirrors
                const status = mirrors ? `已配置 ${mirrors.length} 个地址` : '未读取'
                return (
                  <label className="check" key={host.id}>
                    <input type="checkbox" checked={selected.includes(host.id)} onChange={() => select(toggle(selected, host.id))} />
                    <span className="grow"><strong>{host.name}</strong><small>{host.ip} · {status}</small></span>
                  </label>
                )
              })}
            </div>
          </section>
          <section className="cf-section dk-mirror-addresses">
            <h3>加速源地址</h3>
            <div className="pills">
              <Tag active={!clear} onClick={() => setClear(false)}>设置地址</Tag>
              <Tag active={clear} onClick={() => setClear(true)}>清空列表</Tag>
            </div>
            {clear ? <p className="warning">将清空所选主机的加速源草稿。</p> : (
              <label>每行一个地址，按优先顺序填写
                <textarea value={draft} spellCheck={false} placeholder="https://mirror.example.com"
                  onChange={(event) => edit(event.target.value)} />
              </label>
            )}
            {invalid && <p role="alert" className="critical">请使用不含凭据、查询参数或片段的 HTTPS 地址。</p>}
          </section>
          <section className="cf-section dk-mirror-preview">
            <div className="spread"><h3>配置预览</h3>
              {(clear || urls.length > 0) && <Copy value={preview} label="复制片段" />}
            </div>
            <pre>{clear || urls.length ? preview : '填写地址后可预览配置片段'}</pre>
            <p>草稿保存在控制端，运行配置由探针回读。</p>
            <details><summary>查看应用步骤</summary>
              <p>在目标主机备份 Docker 守护进程配置，合并上方配置片段并校验。安排维护窗口重启 Docker，再刷新主机配置核对加速地址。</p>
            </details>
          </section>
          {errors.map((error, index) => <p role="alert" key={index} className="critical">{error}</p>)}
        </div>
        <footer className="actions">
          <Button variant="text" onClick={close}>取消</Button>
          <Submit disabled={!ready}>核对草稿</Submit>
        </footer>
      </form>
      {review && (
        <Confirm title="核对加速源草稿" confirm="保存草稿" onClose={() => confirm(false)} onConfirm={save}>
          <p>将覆盖以下 {targets.length} 台主机的草稿，运行配置由探针回读。</p>
          <p>{urls.join(' → ') || '清空加速源草稿'}</p>
          {targets.map(({ host }) => <p key={host.id}>{host.name} · {host.ip}</p>)}
        </Confirm>
      )}
    </Panel>
  )
}
