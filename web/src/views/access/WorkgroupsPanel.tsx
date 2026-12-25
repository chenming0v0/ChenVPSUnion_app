import { useState } from 'react'
import { query, segment, send } from '../../api/client'
import { useAction, useMobile } from '../../api/hooks'
import type { Group, User } from '../../api/types'
import { Confirm, ErrorText, Panel } from '../../components/Common'
import { searchText } from '../../components/format'
import { Button, Icon, Select } from '../../components/md'
import { notify, refreshAll, useProfile } from '../../stores/app'
import { groupName } from './MemberForm'
import './workgroups.css'

interface WorkgroupsPanelProps {
  groups: Group[]
  members: User[]
  onClose: () => void
  onChanged: () => void
  onFilterGroup?: (groupId: string) => void
  onViewMember?: (memberId: string) => void
}

export function WorkgroupsPanel({
  groups,
  members,
  onClose,
  onChanged,
  onFilterGroup,
  onViewMember,
}: WorkgroupsPanelProps) {
  const mobile = useMobile()
  const { user: self } = useProfile()
  const createAction = useAction()
  const editAction = useAction()
  const assignAction = useAction()

  const [keyword, setKeyword] = useState('')
  const [creating, setCreating] = useState(false)
  const [createName, setCreateName] = useState('')
  const [createDesc, setCreateDesc] = useState('')

  const [editingId, setEditingId] = useState<string | null>(null)
  const [editName, setEditName] = useState('')
  const [editDesc, setEditDesc] = useState('')

  const [assigningId, setAssigningId] = useState<string | null>(null)
  const [assignChecked, setAssignChecked] = useState<Set<string>>(new Set())

  const [deleting, setDeleting] = useState<Group | null>(null)
  const [migrateTo, setMigrateTo] = useState('')

  const busy = createAction.busy || editAction.busy || assignAction.busy

  const membersByGroup = new Map<string, User[]>()
  for (const member of members) {
    const list = membersByGroup.get(member.groupId)
    if (list) list.push(member)
    else membersByGroup.set(member.groupId, [member])
  }

  const filtered = groups.filter((group) => {
    const inGroup = membersByGroup.get(group.id) ?? []
    return searchText(
      keyword,
      group.name,
      group.description ?? '',
      ...inGroup.flatMap((member) => [member.name, member.email]),
    )
  })

  function openCreate() {
    setCreating((prev) => !prev)
    setEditingId(null)
    setAssigningId(null)
    createAction.setError('')
    setCreateName('')
    setCreateDesc('')
  }

  function startEdit(group: Group) {
    setCreating(false)
    setAssigningId(null)
    setEditingId(group.id)
    setEditName(group.name)
    setEditDesc(group.description ?? '')
    editAction.setError('')
  }

  function toggleAssign(group: Group) {
    setCreating(false)
    setEditingId(null)
    assignAction.setError('')
    setAssignChecked(new Set())
    setAssigningId((prev) => (prev === group.id ? null : group.id))
  }

  function startDelete(group: Group) {
    const others = groups.filter((item) => item.id !== group.id)
    setMigrateTo(others[0]?.id ?? '')
    setDeleting(group)
  }

  async function submitCreate() {
    const name = createName.trim()
    const description = createDesc.trim()
    if (!name) {
      createAction.setError('请填写工作组名称')
      return
    }
    await send('/groups', { name, description })
    notify(`已创建工作组「${name}」`)
    setCreating(false)
    setCreateName('')
    setCreateDesc('')
    onChanged()
  }

  async function submitEdit(group: Group) {
    const name = editName.trim()
    const description = editDesc.trim()
    if (!name) {
      editAction.setError('工作组名称不能为空')
      return
    }
    await send(`/groups/${segment(group.id)}`, { name, description }, 'PATCH')
    notify(`已更新工作组「${name}」`)
    setEditingId(null)
    onChanged()
  }

  async function submitAssign(group: Group) {
    const userIds = Array.from(assignChecked)
    if (!userIds.length) {
      assignAction.setError('请至少选择一名成员')
      return
    }
    await send(`/groups/${segment(group.id)}/members`, { userIds })
    notify(`已将 ${userIds.length} 名成员移入「${group.name}」`)
    setAssigningId(null)
    setAssignChecked(new Set())
    if (userIds.includes(self.id)) void refreshAll(true)
    onChanged()
  }

  async function confirmDelete() {
    if (!deleting) return
    const count = deleting.memberCount ?? (membersByGroup.get(deleting.id)?.length ?? 0)
    const suffix = count > 0 ? `?${query({ targetGroupId: migrateTo })}` : ''
    await send(`/groups/${segment(deleting.id)}${suffix}`, {}, 'DELETE')
    const targetName = groupName(groups, migrateTo)
    notify(
      count > 0
        ? `已删除「${deleting.name}」，${count} 名成员已迁移至「${targetName}」`
        : `已删除工作组「${deleting.name}」`,
    )
    const affectedSelf = self.groupId === deleting.id
    if (editingId === deleting.id) setEditingId(null)
    if (assigningId === deleting.id) setAssigningId(null)
    setDeleting(null)
    if (affectedSelf) void refreshAll(true)
    onChanged()
  }

  const deleteCount = deleting ? (deleting.memberCount ?? (membersByGroup.get(deleting.id)?.length ?? 0)) : 0
  const deleteMembers = deleting ? (membersByGroup.get(deleting.id) ?? []) : []
  const deleteTargets = deleting ? groups.filter((item) => item.id !== deleting.id) : []

  return (
    <Panel
      className="workgroups-sheet"
      icon="workspaces"
      title="工作组管理"
      subtitle={`共 ${groups.length} 个工作组 · ${members.length} 名可见成员`}
      back={mobile}
      busy={busy}
      onClose={onClose}
    >
      <div className="panel-body stack">
        <div className="wg-toolbar">
          <label className="m3-search-box wg-search-box">
            <Icon name="search" />
            <input
              className="m3-tool-input"
              aria-label="搜索工作组"
              placeholder="搜索工作组名称、说明或成员..."
              value={keyword}
              onChange={(event) => setKeyword(event.target.value)}
            />
          </label>
          <button
            type="button"
            className={`m3-tool-btn ${creating ? 'outlined' : 'primary'}`}
            onClick={openCreate}
          >
            <Icon name={creating ? 'close' : 'add'} />
            <span>{creating ? '取消新建' : '新建工作组'}</span>
          </button>
        </div>

        {creating && (
          <form
            className="wg-form-card"
            onSubmit={(event) => {
              event.preventDefault()
              void createAction.run(submitCreate)
            }}
          >
            <div className="wg-form-head">
              <Icon name="create_new_folder" />
              <span>新建工作组</span>
            </div>
            <label className="wg-field">
              <span>
                工作组名称 <em>*</em>
              </span>
              <input
                className="wg-input"
                aria-label="新工作组名称"
                maxLength={64}
                required
                data-focus=""
                placeholder="如：生产环境运维组"
                value={createName}
                onChange={(event) => setCreateName(event.target.value)}
              />
            </label>
            <label className="wg-field">
              <span>分组说明（选填）</span>
              <input
                className="wg-input"
                aria-label="新工作组说明"
                maxLength={240}
                placeholder="说明该工作组负责的业务或协作范围"
                value={createDesc}
                onChange={(event) => setCreateDesc(event.target.value)}
              />
            </label>
            <ErrorText text={createAction.error} />
            <div className="wg-form-actions">
              <button
                type="button"
                className="m3-row-btn"
                disabled={createAction.busy}
                onClick={() => setCreating(false)}
              >
                取消
              </button>
              <button
                type="submit"
                className="m3-tool-btn primary sm"
                disabled={createAction.busy || !createName.trim()}
              >
                <Icon name="check" />
                <span>确认创建</span>
              </button>
            </div>
          </form>
        )}

        {filtered.length ? (
          filtered.map((group) => {
            const inGroup = membersByGroup.get(group.id) ?? []
            const count = group.memberCount ?? inGroup.length
            const extraCount = Math.max(0, count - inGroup.length)
            const isMine = self.groupId === group.id
            const isEditing = editingId === group.id
            const isAssigning = assigningId === group.id
            const canDelete = groups.length > 1
            const candidates = members.filter(
              (member) =>
                member.groupId !== group.id &&
                (self.role === 'Owner' || member.id === self.id || member.role !== 'Owner'),
            )

            if (isEditing) {
              return (
                <form
                  key={group.id}
                  className="wg-card is-active"
                  aria-label={`编辑工作组 ${group.name}`}
                  onSubmit={(event) => {
                    event.preventDefault()
                    void editAction.run(() => submitEdit(group))
                  }}
                >
                  <div className="wg-form-head">
                    <Icon name="edit" />
                    <span>编辑工作组</span>
                  </div>
                  <label className="wg-field">
                    <span>
                      工作组名称 <em>*</em>
                    </span>
                    <input
                      className="wg-input"
                      aria-label="编辑工作组名称"
                      maxLength={64}
                      required
                      value={editName}
                      onChange={(event) => setEditName(event.target.value)}
                    />
                  </label>
                  <label className="wg-field">
                    <span>分组说明（选填）</span>
                    <input
                      className="wg-input"
                      aria-label="编辑工作组说明"
                      maxLength={240}
                      placeholder="说明该工作组负责的业务或协作范围"
                      value={editDesc}
                      onChange={(event) => setEditDesc(event.target.value)}
                    />
                  </label>
                  {count > 0 && (
                    <div className="wg-hint">
                      <Icon name="info" />
                      <span>保存后将同步更新组内 {count} 名成员的所属工作组名称</span>
                    </div>
                  )}
                  <ErrorText text={editAction.error} />
                  <div className="wg-form-actions">
                    <button
                      type="button"
                      className="m3-row-btn"
                      disabled={editAction.busy}
                      onClick={() => setEditingId(null)}
                    >
                      取消
                    </button>
                    <button
                      type="submit"
                      className="m3-tool-btn primary sm"
                      disabled={editAction.busy || !editName.trim()}
                    >
                      <Icon name="check" />
                      <span>保存修改</span>
                    </button>
                  </div>
                </form>
              )
            }

            return (
              <article
                key={group.id}
                className={`wg-card${isAssigning ? ' is-active' : ''}`}
                aria-label={`工作组 ${group.name}`}
              >
                <div className="wg-card-head">
                  <span className="wg-ico">
                    <Icon name="workspaces" />
                  </span>
                  <div className="wg-title-wrap">
                    <div className="wg-name-row">
                      <span className="wg-name">{group.name}</span>
                      {isMine && <span className="m3-self-dot">当前所属</span>}
                    </div>
                    <div className="wg-desc">{group.description || '暂无分组说明'}</div>
                  </div>
                  <span className={`status-pill ${count ? 'primary' : 'neutral'}`}>{count} 人</span>
                </div>

                <div className="wg-members-strip">
                  {inGroup.length ? (
                    <>
                      {inGroup.slice(0, 6).map((member) => (
                        <button
                          key={member.id}
                          type="button"
                          className="wg-member-pill"
                          onClick={() => onViewMember?.(member.id)}
                          disabled={!onViewMember}
                          title={onViewMember ? `查看 ${member.name} 详情` : member.name}
                        >
                          <span className="wg-member-avatar" data-role={member.role}>
                            {member.role === 'Owner' ? (
                              <img className="avatar-img" src="/assets/avatar-owner.png" alt="" />
                            ) : (
                              Array.from(member.name)[0]
                            )}
                          </span>
                          <span>{member.name}</span>
                        </button>
                      ))}
                      {inGroup.length > 6 && <span className="wg-member-more">+{inGroup.length - 6}</span>}
                      {extraCount > 0 && <span className="wg-member-more">另有 {extraCount} 人</span>}
                    </>
                  ) : count > 0 ? (
                    <span className="wg-empty-hint">该工作组内有 {count} 名其他管理范围成员</span>
                  ) : (
                    <span className="wg-empty-hint">暂无成员，可点击「分配成员」移入成员</span>
                  )}
                </div>

                {isAssigning && (
                  <div className="wg-assign-box">
                    <div className="wg-assign-title">选择要移入「{group.name}」的成员</div>
                    {candidates.length ? (
                      <>
                        <div className="wg-assign-list">
                          {candidates.map((member) => {
                            const checked = assignChecked.has(member.id)
                            return (
                              <label key={member.id} className="wg-assign-row">
                                <md-checkbox
                                  checked={checked}
                                  aria-label={`移入 ${member.name}`}
                                  onChange={() => {
                                    const next = new Set(assignChecked)
                                    if (checked) next.delete(member.id)
                                    else next.add(member.id)
                                    setAssignChecked(next)
                                  }}
                                />
                                <span className="wg-member-avatar" data-role={member.role}>
                                  {member.role === 'Owner' ? (
                                    <img className="avatar-img" src="/assets/avatar-owner.png" alt="" />
                                  ) : (
                                    Array.from(member.name)[0]
                                  )}
                                </span>
                                <span className="wg-assign-meta">
                                  <span className="wg-assign-name">{member.name}</span>
                                  <span className="wg-assign-sub">
                                    当前：{groupName(groups, member.groupId)} · {member.role}
                                  </span>
                                </span>
                              </label>
                            )
                          })}
                        </div>
                        <ErrorText text={assignAction.error} />
                        <div className="wg-form-actions">
                          <button
                            type="button"
                            className="m3-row-btn"
                            disabled={assignAction.busy}
                            onClick={() => setAssigningId(null)}
                          >
                            取消
                          </button>
                          <button
                            type="button"
                            className="m3-tool-btn primary sm"
                            disabled={assignAction.busy || !assignChecked.size}
                            onClick={() => void assignAction.run(() => submitAssign(group))}
                          >
                            <Icon name="drive_file_move" />
                            <span>移入所选成员</span>
                          </button>
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="wg-empty-hint">所有可管理成员均已在该工作组内</div>
                        <div className="wg-form-actions">
                          <button type="button" className="m3-row-btn" onClick={() => setAssigningId(null)}>
                            收起
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                )}

                <div className="wg-card-foot">
                  {onFilterGroup && (
                    <button
                      type="button"
                      className="m3-row-btn"
                      onClick={() => onFilterGroup(group.id)}
                    >
                      <Icon name="filter_list" />
                      <span>筛选成员</span>
                    </button>
                  )}
                  <button
                    type="button"
                    className={`m3-row-btn${isAssigning ? ' tonal' : ''}`}
                    onClick={() => toggleAssign(group)}
                  >
                    <Icon name="group_add" />
                    <span>分配成员</span>
                  </button>
                  <button
                    type="button"
                    className="m3-row-btn tonal"
                    onClick={() => startEdit(group)}
                  >
                    <Icon name="edit" />
                    <span>编辑</span>
                  </button>
                  <button
                    type="button"
                    className="m3-row-btn danger"
                    disabled={!canDelete}
                    title={canDelete ? `删除 ${group.name}` : '至少需保留一个工作组'}
                    onClick={() => startDelete(group)}
                  >
                    <Icon name="delete_outline" />
                    <span>删除</span>
                  </button>
                </div>
              </article>
            )
          })
        ) : (
          <div className="wg-empty-card">
            <Icon name="workspaces" />
            <div>{keyword ? '没有匹配的工作组' : '暂无工作组'}</div>
            {keyword && (
              <Button variant="outline" onClick={() => setKeyword('')}>
                清空搜索
              </Button>
            )}
          </div>
        )}
      </div>

      {!mobile && (
        <footer className="actions">
          <span className="wg-foot-note">支持新建、重命名、成员归属调整与迁移删除</span>
          <Button variant="text" onClick={onClose}>
            关闭
          </Button>
        </footer>
      )}

      {deleting && (
        <Confirm
          title={`删除工作组「${deleting.name}」`}
          confirm="确认删除"
          danger
          onClose={() => setDeleting(null)}
          onConfirm={confirmDelete}
        >
          {deleteCount > 0 ? (
            <>
              <p>
                当前有 <strong>{deleteCount} 名成员</strong> 属于该工作组。删除前请选择将他们迁移到的目标工作组：
              </p>
              <Select label="成员迁移至" value={migrateTo} onValue={setMigrateTo}>
                {deleteTargets.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </Select>
              {deleteMembers.length > 0 && (
                <ul className="wg-confirm-list">
                  {deleteMembers.map((member) => (
                    <li key={member.id}>
                      <span>{member.name}</span>
                      <span className="muted">{member.role}</span>
                    </li>
                  ))}
                </ul>
              )}
            </>
          ) : (
            <p>工作组「{deleting.name}」当前没有成员，删除后无法恢复。</p>
          )}
        </Confirm>
      )}
    </Panel>
  )
}
