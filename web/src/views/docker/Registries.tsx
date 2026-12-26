import { useState } from 'react'
import { segment, send } from '../../api/client'
import { useAction, useRemote } from '../../api/hooks'
import type { Registry } from '../../api/types'
import { AsyncState, Confirm, Copy, Empty, ErrorText, Panel } from '../../components/Common'
import { searchText } from '../../components/format'
import { Button, Field, Icon, Password, Submit } from '../../components/md'
import { notify, useProfile, useRevision } from '../../stores/app'

export function RegistryForm({ onClose, saved, desktop }: {
  onClose: () => void
  saved: () => void
  desktop?: boolean
}) {
  const action = useAction()
  async function create(form: HTMLFormElement) {
    const data = Object.fromEntries(new FormData(form))
    await send('/registries', data)
    notify('已添加镜像仓库')
    saved()
  }
  return (
    <Panel
      icon="inventory_2"
      title="添加仓库"
      subtitle="配置私有或加速镜像仓库地址与认证信息"
      onClose={onClose}
      busy={action.busy}
    >
      <form
        className="panel-form"
        autoComplete="off"
        onSubmit={(event) => {
          event.preventDefault()
          const form = event.currentTarget
          void action.run(() => create(form))
        }}
      >
        <div className="panel-body stack">
          <section className="cf-section">
            <div className="cf-section-head">
              <Icon name="dns" />
              仓库信息与凭据
            </div>
            <Field label="仓库名称" name="name" required data-focus={desktop ? undefined : ''}
              placeholder={desktop ? '如：自建私有仓库' : undefined} />
            <Field label="仓库地址" name="url" required placeholder={desktop ? '如：https://registry.example.com' : 'https://'} spellCheck={false} />
            <div className="cf-grid-2">
              <Field label="用户名（选填）" name="user" placeholder={desktop ? '可选' : undefined} />
              <Password label="密码或访问令牌（选填）" name="password" autoComplete="new-password" />
            </div>
            <Field label="备注（选填）" name="remark" placeholder={desktop ? '可选' : undefined} />
          </section>
        </div>
        <footer className="stack">
          <ErrorText text={action.error} />
          <div className="actions">
            <Button variant="text" disabled={action.busy} onClick={onClose}>
              取消
            </Button>
            <Submit busy={action.busy}>保存仓库</Submit>
          </div>
        </footer>
      </form>
    </Panel>
  )
}
export function Registries({ search, grid }: { search: string; grid: boolean }) {
  const manageable = useProfile().user.role === 'Owner'
  const result = useRemote<Registry[]>('/registries', useRevision())
  const [target, select] = useState<Registry>()
  const [adding, add] = useState(false)
  const visible = (result.data ?? []).filter((item) =>
    searchText(search, item.name, item.url, item.remark, item.user),
  )
  async function remove() {
    if (!target) return
    await send(`/registries/${segment(target.id)}`, {}, 'DELETE')
    select(undefined)
    result.reload()
    notify('已删除仓库')
  }
  return (
    <>
      <div className="spread">
        <h3>仓库地址簿</h3>
        {manageable && (
          <Button variant="primary" icon="add" onClick={() => add(true)}>
            添加仓库
          </Button>
        )}
      </div>
      <AsyncState value={result} />
      {!result.loading && !result.error && !visible.length && (
        <Empty title="暂无匹配的镜像仓库" icon="inventory_2" />
      )}
      <div className={grid ? 'card-grid' : 'docker-list'}>
        {visible.map((item) => (
          <article key={item.id} className="card stack">
            <div className="inline">
              <h3 className="grow">{item.name}</h3>
              <Copy value={item.url} label="复制仓库地址" />
            </div>
            <dl className="info">
              <dt>地址</dt>
              <dd className="mono">{item.url}</dd>
              <dt>账号</dt>
              <dd>{item.user || '匿名'}</dd>
              <dt>备注</dt>
              <dd>{item.remark || '—'}</dd>
            </dl>
            {manageable && (
              <div className="actions">
                <Button variant="outline" icon="delete" onClick={() => select(item)}>
                  删除仓库
                </Button>
              </div>
            )}
          </article>
        ))}
      </div>
      {adding && (
        <RegistryForm
          onClose={() => add(false)}
          saved={() => {
            add(false)
            result.reload()
          }}
        />
      )}
      {target && (
        <Confirm title="删除仓库" confirm="确认删除" onClose={() => select(undefined)} onConfirm={remove}>
          <p>将从地址簿中删除 {target.name} 及其访问凭据。</p>
        </Confirm>
      )}
    </>
  )
}
