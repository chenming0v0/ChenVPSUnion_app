import { useRef, useState } from 'react'
import { send } from '../../api/client'
import { useMobile } from '../../api/hooks'
import { can } from '../../api/permissions'
import type { Token, User } from '../../api/types'
import { Confirm, Panel, Tag } from '../../components/Common'
import { Button, Field, Icon, Select, Submit } from '../../components/md'
import { useProfile, useServers } from '../../stores/app'
import { HostList, HostPicker, PermissionList, PermissionPicker } from './Scope'

function nextWeek() {
  const date = new Date(Date.now() + 7 * 86400000)
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}
export function TokenForm({
  members,
  onClose,
  saved,
}: {
  members: User[]
  onClose: () => void
  saved: (secret: string) => void
}) {
  const profile = useProfile()
  const desktop = !useMobile()
  const hosts = useServers()
  const readOnly = ['server:read', 'docker:read'].filter((code) => can(profile.user, code))
  const [name, setName] = useState('')
  const [owner, setOwner] = useState(profile.user.name)
  const [ownerId, setOwnerId] = useState(profile.user.id)
  const assigned = members.find((member) => member.id === ownerId)
  const [purpose, setPurpose] = useState('')
  const [task, setTask] = useState('')
  const [expires, setExpires] = useState(nextWeek)
  const [ids, setIds] = useState<string[]>([])
  const allSelected = !!hosts.length && hosts.length === ids.length && hosts.every((host) => ids.includes(host.id))
  const [scopes, setScopes] = useState<string[]>([])
  const [preview, review] = useState(false)
  const [submitted, validate] = useState(false)
  const invalidDate = !expires || Date.parse(expires) <= Date.now()
  const form = useRef<HTMLFormElement>(null)
  function selectHosts() {
    if (allSelected) setIds([])
    form.current?.querySelector<HTMLInputElement>('.grant-search input')?.focus()
  }
  function check() {
    validate(true)
    if (!ids.length || !scopes.length) {
      const selector = ids.length ? 'permission-picker' : 'host-picker'
      requestAnimationFrame(() =>
        form.current?.querySelector(`[data-testid=${selector}]`)?.scrollIntoView({ block: 'center' }),
      )
      return
    }
    if (!form.current?.reportValidity()) return
    if (invalidDate) {
      form.current.querySelector<HTMLInputElement>('input[type=datetime-local]')?.focus()
      return
    }
    review(true)
  }
  async function issue() {
    const body = {
      name: name.trim(),
      owner: owner.trim(),
      ownerId: ownerId || undefined,
      purpose: purpose.trim(),
      task: task.trim(),
      serverIds: ids,
      scopes,
      expiresAt: new Date(expires).toISOString(),
    }
    const { secret } = await send<{ token: Token; secret: string }>('/tokens', body)
    saved(secret)
  }
  return (
    <Panel
      icon="vpn_key"
      className="token-create"
      title="签发新 Token"
      subtitle="默认空选主机与操作权限，按需最小授权"
      onClose={onClose}
    >
      <form
        className="panel-form"
        ref={form}
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          check()
        }}
      >
        <div className="panel-body stack">
          <section className="cf-section">
            <div className="cf-section-head">
              <Icon name="bolt" />
              推荐预设（可选）
            </div>
            <div className="stack preset">
              <Button
                variant="outline"
                icon={desktop ? 'bolt' : 'timer'}
                disabled={!readOnly.length}
                onClick={() => {
                  setScopes(readOnly)
                  setExpires(nextWeek())
                }}
              >
                短期只读监控（7 天）
              </Button>
              {desktop ? (
                <Button variant="outline" disabled={!ids.length && !scopes.length} onClick={() => {
                  setScopes([])
                  setIds([])
                }}>
                  清空选择
                </Button>
              ) : (
                <small className="cf-hint">预设仅授予主机与 Docker 查看权限，主机按下方名单授权。</small>
              )}
            </div>
          </section>
          <section className="cf-section">
            <div className="cf-section-head">
              <Icon name="badge" />
              基本信息与归属
            </div>
            <div className="fields">
              <Field data-focus={desktop ? undefined : ''} label="Token 名称" placeholder={desktop ? '如：巡检只读令牌' : undefined} value={name} onValue={setName} required pattern=".*\S.*" />
              <Field
                label="负责人"
                name={desktop ? 'owner' : undefined}
                value={owner}
                onValue={(value) => {
                  setOwner(value)
                  setOwnerId('')
                }}
                required
                pattern=".*\S.*"
              />
              <div className="span">
                <Select
                  label="关联团队成员"
                  value={ownerId}
                  onValue={(value) => {
                    setOwnerId(value)
                    const member = members.find((item) => item.id === value)
                    if (member) setOwner(member.name)
                  }}
                >
                  <option value="">手动填写</option>
                  {members.map((member) => (
                    <option key={member.id} value={member.id}>
                      {member.name} · {member.email}
                    </option>
                  ))}
                </Select>
              </div>
              <Field label="用途" name={desktop ? 'purpose' : undefined} placeholder={desktop ? '如：定时采集或自动部署' : undefined} required value={purpose} onValue={setPurpose} pattern=".*\S.*" />
              <Field label="关联任务（选填）" value={task} onValue={setTask} />
              <div className="span">
                <Field
                  label="到期时间（本地时间）"
                  type="datetime-local"
                  required
                  value={expires}
                  onValue={setExpires}
                  hint={submitted && invalidDate ? '到期时间须晚于当前时间' : undefined}
                />
              </div>
            </div>
          </section>
          {desktop && <h3 className="grant-title">授权主机</h3>}
          <section className={desktop ? 'cf-section grant-hosts' : 'cf-section'}>
            {desktop ? (
              <div className="pills">
                <Tag active={!allSelected} onClick={selectHosts}>
                  指定主机{ids.length > 0 && !allSelected && ` ${ids.length}`}
                </Tag>
                <Tag active={allSelected} disabled={!hosts.length} onClick={() => setIds(hosts.map((host) => host.id))}>
                  全部主机 {hosts.length}
                </Tag>
              </div>
            ) : (
              <div className="cf-section-head">
                <Icon name="dns" />
                授权主机范围（必选 · 初始为空）
              </div>
            )}
            <HostPicker
              compact={desktop}
              selected={ids}
              onChange={setIds}
              error={submitted && !ids.length ? '请至少选择一台授权主机' : ''}
            />
          </section>
          {desktop && <h3 className="grant-title">允许操作</h3>}
          <section className={desktop ? 'cf-section grant-scopes' : 'cf-section'}>
            {!desktop && (
              <div className="cf-section-head">
                <Icon name="shield" />
                操作权限 Scopes（必选 · 初始不含变更操作）
              </div>
            )}
            <PermissionPicker
              token
              selected={scopes}
              onChange={setScopes}
              error={submitted && !scopes.length ? '请至少选择一项操作权限' : ''}
            />
          </section>
        </div>
        <footer className="actions">
          <Button variant="text" onClick={onClose}>
            取消
          </Button>
          <Submit>核对授权</Submit>
        </footer>
      </form>
      {preview && (
        <Confirm
          title="核对 Token 授权"
          onClose={() => review(false)}
          confirm="确认签发"
          onConfirm={issue}
          danger={false}
        >
          <h3>{name}</h3>
          <dl className="info">
            <dt>负责人</dt>
            <dd>
              {owner}
              {assigned && ` · ${assigned.email}`}
            </dd>
            <dt>用途</dt>
            <dd>{purpose}</dd>
            <dt>关联任务</dt>
            <dd>{task || '未填写'}</dd>
            <dt>到期时间</dt>
            <dd>{expires.replace('T', ' ')}</dd>
          </dl>
          <h3>主机名单 · {ids.length} 台</h3>
          <p className="muted">仅授权以下主机，今后新增的主机需另行授权。</p>
          <HostList ids={ids} />
          <h3>操作权限 · {scopes.length} 项</h3>
          <PermissionList codes={scopes} />
          {scopes.some((code) => !code.endsWith(':read')) && (
            <p className="notice">
              <Icon name="warning" />
              本次授权包含写入或执行操作。
            </p>
          )}
        </Confirm>
      )}
    </Panel>
  )
}
