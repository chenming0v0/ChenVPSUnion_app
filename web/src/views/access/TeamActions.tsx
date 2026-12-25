import { useId, useState } from 'react'
import { message, segment, send, sessionGeneration } from '../../api/client'
import type { Group, User } from '../../api/types'
import { Confirm } from '../../components/Common'
import { Icon, Select } from '../../components/md'
import { notify } from '../../stores/app'
import { groupName } from './MemberForm'

const operations = ['恢复访问', '暂停访问', '收回全部主机', '移除成员'] as const
type Operation = (typeof operations)[number]

function applicable(member: User, operation: Operation) {
  switch (operation) {
    case '恢复访问': return member.status === 'paused'
    case '暂停访问': return member.status === 'active'
    case '收回全部主机': return member.includeFutureHosts || member.hostCount > 0
    case '移除成员': return true
  }
}

async function apply(member: User, operation: Operation) {
  const path = `/members/${segment(member.id)}`
  if (operation === '移除成员') return send(path, {}, 'DELETE')
  if (operation === '收回全部主机') return send(path, { serverIds: [], includeFutureHosts: false }, 'PATCH')
  return send(path, { status: operation === '暂停访问' ? 'paused' : 'active' }, 'PATCH')
}

interface ActionsProps {
  members: User[]
  groups?: Group[]
  mobile?: boolean
  onDone: () => void
  details?: () => void
  edit?: () => void
}

// 单行和批量共用同一套确认与授权路径。只传入后端允许管理的成员，不含本人和所有者。
export function TeamActions({ members, groups = [], onDone, details, edit, mobile }: ActionsProps) {
  const menuId = useId()
  const [pending, setPending] = useState<{ operation: Operation; targets: User[] }>()
  const [moveTargets, setMoveTargets] = useState<User[]>()
  const [targetGroup, setTargetGroup] = useState('')
  const batch = !details
  const member = members[0]
  const suspended = member?.status === 'paused'
  const [roleChange, setRoleChange] = useState<{ member: User; role: string }>()
  const levels = ['Viewer', 'Member', 'Admin']
  const level = member ? levels.indexOf(member.role) : -1
  function changeRole(offset: number) {
    const role = levels[level + offset]
    if (member && level >= 0 && role) setRoleChange({ member, role })
  }
  async function confirm() {
    if (!pending) return
    const { operation, targets } = pending
    const generation = sessionGeneration()
    // 后端逐项写入；失败时只保留尚未完成的项，防止重试重复提交。
    for (const [index, member] of targets.entries()) {
      if (generation !== sessionGeneration()) throw new Error('会话已切换，请重新选择成员')
      try {
        await apply(member, operation)
      } catch (error) {
        setPending({ operation, targets: targets.slice(index) })
        throw new Error(`${member.name}：${message(error)}（本次已完成 ${index} 项）`)
      }
    }
    setPending(undefined)
    onDone()
    notify(`${operation}：已完成 ${targets.length} 项`)
  }
  return (
    <>
      {mobile && !batch && (
        <>
          <button className={`m3-row-btn ${suspended ? 'ok' : 'danger'}`} disabled={!member}
            onClick={() => setPending({ operation: suspended ? '恢复访问' : '暂停访问', targets: members })}>
            {suspended ? '启用' : '禁用'}
          </button>
          <button className="m3-row-btn" disabled={!edit} onClick={edit}>编辑</button>
          <button className="m3-row-btn warn" disabled={level < 0 || level === levels.length - 1} onClick={() => changeRole(1)}>提升</button>
          <button className="m3-row-btn tonal" disabled={level <= 0} onClick={() => changeRole(-1)}>降级</button>
        </>
      )}
      <button
        type="button" popoverTarget={menuId} disabled={batch && !members.length}
        className={batch ? `m3-tool-btn ${mobile ? 'outlined sm' : 'tonal'}` : 'm3-row-btn icon-only'}
        aria-label={batch ? '批量操作' : '更多操作'} title={batch ? undefined : '更多操作'}
      >
        <Icon name={batch ? 'expand_more' : 'more_horiz'} />
        {batch && <span>批量操作</span>}
        {batch && members.length > 0 && <span className="m3-tool-badge">{members.length}</span>}
      </button>
      <div id={menuId} className={`team-menu ${batch ? 'batch' : ''}`} popover="auto"
        onClick={(event) => event.currentTarget.hidePopover()}>
        {details && <button onClick={details}><Icon name="visibility" />查看详情</button>}
        {edit && <button onClick={edit}><Icon name="tune" />分配主机与权限</button>}
        {batch && groups.length > 0 && (
          <button
            disabled={!members.length}
            onClick={() => {
              setTargetGroup(groups[0]?.id ?? '')
              setMoveTargets(members)
            }}
          >
            <Icon name="drive_file_move" />批量调整工作组
          </button>
        )}
        {operations.map((operation, index) => {
          const targets = members.filter((user) => applicable(user, operation))
          if (!targets.length && !batch) return null
          return (
            <button key={operation} disabled={!targets.length} className={operation === '移除成员' ? 'critical' : ''}
              onClick={() => setPending({ operation, targets })}>
              <Icon name={['play_circle', 'pause_circle', 'link_off', 'person_remove'][index]} />
              {batch && '批量'}{operation}
            </button>
          )
        })}
      </div>
      {moveTargets && (
        <Confirm
          title="批量调整工作组"
          confirm="确认调整"
          danger={false}
          onClose={() => setMoveTargets(undefined)}
          onConfirm={async () => {
            if (!targetGroup) throw new Error('请选择目标工作组')
            await send(`/groups/${segment(targetGroup)}/members`, { userIds: moveTargets.map((item) => item.id) })
            const label = groupName(groups, targetGroup)
            setMoveTargets(undefined)
            onDone()
            notify(`已将 ${moveTargets.length} 名成员移入「${label}」`)
          }}
        >
          <p>将以下 {moveTargets.length} 名成员归入目标工作组（仅调整分组，不修改角色和主机权限）：</p>
          <Select label="目标工作组" value={targetGroup} onValue={setTargetGroup}>
            {groups.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </Select>
          <ul>
            {moveTargets.map((user) => (
              <li className="break" key={user.id}>
                {user.name} · {groupName(groups, user.groupId)}
              </li>
            ))}
          </ul>
        </Confirm>
      )}
      {roleChange && (
        <Confirm title="确认变更角色" confirm="确认变更" onClose={() => setRoleChange(undefined)}
          onConfirm={async () => {
            if (!member || member.id !== roleChange.member.id || member.role !== roleChange.member.role)
              throw new Error('成员状态有变，请重新核对角色')
            await send(`/members/${segment(member.id)}`, { role: roleChange.role }, 'PATCH')
            setRoleChange(undefined)
            onDone()
            notify(`已更新 ${member.name} 的角色`)
          }}>
          <p>{roleChange.member.name} · {roleChange.member.email}</p>
          <p>团队角色：{roleChange.member.role} → {roleChange.role}</p>
          <p>本次仅调整角色，不会修改已分配的主机和功能权限。如需调整权限，请使用编辑。</p>
        </Confirm>
      )}
      {pending && (
        <Confirm title={`确认${pending.operation}`} confirm={`确认${pending.operation}`} danger={pending.operation !== '恢复访问'}
          onClose={() => setPending(undefined)} onConfirm={confirm}>
          <p>将对以下 {pending.targets.length} 名成员执行「{pending.operation}」。</p>
          <ul>
            {pending.targets.map((user) => (
              <li className="break" key={user.id}>
                {user.name} · {user.email} · {user.hostCount} 台主机
                {user.automations?.map((token) => <p key={token.id}>{token.name} · {token.task}</p>)}
              </li>
            ))}
          </ul>
          {pending.operation === '暂停访问' && <p>将退出登录，暂停期间该成员签发的凭据不可用。</p>}
          {pending.operation === '移除成员' && <p>将同时删除该成员签发的凭据，请先核对自动化任务。</p>}
          {pending.operation === '移除成员' && <p className="critical">移除后无法撤销。</p>}
          {pending.operation === '收回全部主机' && <p>也将取消对今后新增主机的访问权限。</p>}
        </Confirm>
      )}
    </>
  )
}
