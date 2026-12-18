import { useEffect, useState } from 'react'
import { segment, send } from '../../api/client'
import { useAction } from '../../api/hooks'
import { can } from '../../api/permissions'
import type { DockerSettings, Server } from '../../api/types'
import { ErrorText, Secret } from '../../components/Common'
import { Button, Submit } from '../../components/md'
import { notify, useProfile } from '../../stores/app'

export function Mirrors({
  host,
  settings,
  reload,
}: {
  host: Server
  settings: DockerSettings
  reload: () => void
}) {
  const editable = can(useProfile().user, 'docker:all')
  const original = (settings.draft ?? []).join('\n')
  const [draft, setDraft] = useState(original)
  const [dirty, edit] = useState(false)
  const action = useAction()
  const urls = draft
    .split('\n')
    .map((url) => url.trim())
    .filter(Boolean)
  useEffect(() => {
    if (!dirty) setDraft(original)
  }, [original, dirty])
  async function save() {
    await send(`/docker/${segment(host.id)}/mirrors`, { draft: urls }, 'PUT')
    edit(false)
    notify('镜像加速草稿已保存')
    reload()
  }
  return (
    <section className="card stack">
      <div className="spread">
        <h3>{host.name}</h3>
        <span className="status-pill neutral">Docker {settings.dockerVersion || '版本未知'}</span>
      </div>
      <dl className="info">
        <dt>数据目录</dt>
        <dd className="mono">{settings.dataRoot || '—'}</dd>
      </dl>
      <hr />
      <h4>镜像加速 · 探针回读</h4>
      {settings.registryMirrors == null ? (
        <p className="subtle">暂未读到运行配置</p>
      ) : settings.registryMirrors.length ? (
        <Secret value={settings.registryMirrors.join('\n')} label="复制当前镜像地址" />
      ) : (
        <p className="muted">当前未配置镜像加速</p>
      )}
      <form
        className="stack"
        onSubmit={(event) => {
          event.preventDefault()
          void action.run(save)
        }}
      >
        <label className="field">
          <span>镜像加速草稿 · 每行一个地址</span>
          <textarea
            value={draft}
            spellCheck={false}
            readOnly={!editable}
            onChange={(event) => {
              setDraft(event.target.value)
              edit(true)
            }}
          />
        </label>
        <small className="muted">草稿保存在控制端。运行配置由探针回读。</small>
        <details>
          <summary>预览配置片段</summary>
          <Secret value={JSON.stringify({ 'registry-mirrors': urls }, null, 2)} label="复制配置片段" />
        </details>
        <ErrorText text={action.error} />
        {editable && (
          <div className="actions">
            {settings.registryMirrors != null && (
              <Button
                variant="text"
                onClick={() => {
                  setDraft(settings.registryMirrors!.join('\n'))
                  edit(true)
                }}
              >
                从回读填入
              </Button>
            )}
            <Submit disabled={!dirty} busy={action.busy}>
              保存草稿
            </Submit>
          </div>
        )}
      </form>
    </section>
  )
}
