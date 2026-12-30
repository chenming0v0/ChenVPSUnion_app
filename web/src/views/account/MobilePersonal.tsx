import { useState, type ReactNode } from 'react'
import { segment, send } from '../../api/client'
import { useAction, useRemote } from '../../api/hooks'
import { can } from '../../api/permissions'
import type { AuditEntry, Group, SecurityOverview, Session } from '../../api/types'
import { AsyncState, Confirm, ErrorText, Panel } from '../../components/Common'
import { searchText } from '../../components/format'
import { Highlight } from '../../components/Highlight'
import { Button, Icon, Ripple } from '../../components/md'
import { notify, refreshAll, useApp, useProfile, useRevision, useServers } from '../../stores/app'
import { AccountAvatar } from './AccountAvatar'
import { actionNames } from './Audit'
import { accountTime, languages } from './accountTime'
import type { AccountPage } from './MobileAccount'
import { MobileProfileEdit, type PersonalField } from './MobileProfileEdit'
import { QrScanDialog } from '../auth/QrScanDialog'
import {
  BackupCodesDialog,
  Email2FADialog,
  OfflineCodeDialog,
  PasskeyManager,
  TrustedDevicesDialog,
  TwoFactor,
  TwoFactorHub,
} from './Security'

type Props = { page: 'profile' | 'security' | 'sync'; open: (page: AccountPage) => void; query: string }
type Row = {
  title: string; icon?: string; value?: string; words?: string; end?: ReactNode; badge?: ReactNode
  action?: string; page?: string; field?: string; sec?: string; muted?: boolean; click: () => void
}
function Item({ row, query }: { row: Row; query?: string }) {
  const { title, icon, value, end, badge, click, field, page, sec, words, action } = row
  return <button type="button" className="m-acc-seg-item" onClick={click}
    data-action={action || (field ? 'm-acc-edit-field' : sec ? 'm-acc-toggle-sec' : 'm-acc-open-page')}
    data-page={page} data-field={field} data-sec={sec} data-acc-filter={[title, words, value].join(' ')}>
    <Ripple />
    {icon && <span className="m-acc-seg-ico"><Icon name={icon} /></span>}
    <div className="m-acc-seg-body">
      <div className="m-acc-seg-title"><Highlight text={title} query={query} /></div>
      {value && <div className={`m-acc-seg-val${field === 'email' && !row.muted ? ' mono' : ''}${row.muted ? ' muted' : ''}`}
        style={{ overflowWrap: 'anywhere', whiteSpace: 'pre-line' }}><Highlight text={value} query={query} /></div>}
      {badge}
    </div>
    {end}
  </button>
}
function Section({ title, sub }: { title: string; sub?: string }) {
  return <div className="m-acc-section-head">
    <div className="m-acc-section-title">{title}</div>
    {sub && <div className="m-acc-section-sub">{sub}</div>}
  </div>
}
function auditZone(timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone) {
  try {
    const parts = new Intl.DateTimeFormat('en', { timeZone, timeZoneName: 'shortOffset' }).formatToParts()
    const offset = parts.find(part => part.type === 'timeZoneName')?.value.replace('GMT', 'UTC')
    if (offset && timeZone !== offset) return `${timeZone} (${offset})`
  } catch {
    // 保留旧账号在当前浏览器中无法解析的时区名称。
  }
  return timeZone
}

const options = [
  ['usb', 'SSH 硬件密钥', '硬件安全密钥'],
  ['contact_emergency', '辅助联系人', '辅助联系人'],
  ['fingerprint', '生物识别解锁', '指纹 / 面容解锁'],
]
const titles = { profile: '个人信息', security: '安全性与登录', sync: '关联的设备与云同步' }

// /sessions reports user agents, not verified hardware identities. Group only for display.
function deviceCategory(agent: string) {
  if (/android/i.test(agent)) return /mobile/i.test(agent) ? 'Android 手机' : 'Android 设备'
  if (/iphone/i.test(agent)) return 'iPhone'
  if (/ipad/i.test(agent)) return 'iPad'
  if (/windows/i.test(agent)) return 'Windows 计算机'
  if (/macintosh/i.test(agent)) return 'Mac 计算机'
  if (/linux/i.test(agent)) return 'Linux 设备'
  return '其他设备'
}

function deviceGroups(sessions: Session[]) {
  const groups = new Map<string, Session[]>()
  for (const session of sessions) {
    const category = deviceCategory(session.device)
    const group = groups.get(category)
    if (group) group.push(session)
    else groups.set(category, [session])
  }
  return [...groups].sort(([, a], [, b]) => Number(b.some(item => item.current)) - Number(a.some(item => item.current)))
}

export default function MobilePersonal({ page, open, query }: Props) {
  const { user } = useProfile()
  const revision = useRevision()
  const hosts = useServers()
  const admin = can(user, 'team:admin')
  const groups = useRemote<Group[]>(page === 'profile' && admin ? '/groups' : null, revision)
  const sessions = useRemote<Session[]>(page !== 'profile' ? '/sessions' : null, revision)
  const [secRev, setSecRev] = useState(0)
  const security = useRemote<SecurityOverview>(page === 'security' ? '/auth/security' : null, revision + secRev)
  const audit = useRemote<AuditEntry[]>(page === 'security' && can(user, 'audit:read') ? '/audit' : null, revision)
  const [edit, setEdit] = useState<PersonalField>()
  const [factor, showFactor] = useState<'hub' | 'totp' | 'passkey' | 'offline' | 'backup' | 'email' | 'trusted' | null>(null)
  const [help, explain] = useState<{ title: string; text: string }>()
  const [targets, choose] = useState<Session[]>()
  const [category, inspect] = useState('')
  const [last, setLast] = useState('')
  const [scanOpen, setScanOpen] = useState(false)
  const action = useAction()
  const enabled = security.data ? security.data.twoFactorEnabled : user.twoFactorEnabled
  const reloadSec = () => {
    setSecRev(n => n + 1)
    audit.reload()
  }
  const team = groups.data?.find(group => group.id === user.groupId)?.name || user.groupId || '未分组'
  const scope = user.role === 'Owner'
    ? `已管理全部 ${hosts.length} 台主机（含今后新增）· 全部权限`
    : `当前可见 ${hosts.length} 台主机`
  const openTeam = () => admin ? open('team') : explain({ title: '角色与所属工作组', text: `${user.role} · ${team}。${scope}，如需调整权限，请联系管理员。` })
  const configure = () => showFactor('hub')
  const devices = () => open('sync')
  const logs = () => open('logs')
  const matches = (row: Row) => searchText(query, row.title, row.words, row.value)
  function list(rows: Row[], muted = false) {
    const filtered = rows.filter(matches)
    if (!filtered.length) return null
    return <div className="m-acc-seg-group">{filtered.map((row, i) =>
      <Item key={row.title + i} row={{ muted, ...row }} query={query} />)}</div>
  }
  const profile: Row[] = [
    { icon: 'photo_camera', title: '个人资料照片', words: '头像', value: '点击切换团队展示头像', muted: true, field: 'avatar', click: () => setEdit('avatar'), end: <span className="m-acc-photo-preview"><AccountAvatar user={user} /></span> },
    { icon: 'badge', title: '姓名', words: '昵称', value: user.name, field: 'name', click: () => setEdit('name') },
    { icon: 'person_outline', title: '角色与所属工作组', words: '团队', value: `${user.role} · ${team}`, field: 'team', click: openTeam },
    { icon: 'mail_outline', title: '邮箱', words: 'email 辅助邮箱', value: `${user.email}\n${user.backupEmail || '未设置辅助地址'}`, field: 'email', click: () => setEdit('email') },
    { icon: 'call', title: '电话', words: '手机号', value: user.phone || '未设置', field: 'phone', click: () => setEdit('phone') },
    { icon: 'schedule', title: '审计日志时区', value: auditZone(user.timezone || undefined), field: 'timezone', click: () => setEdit('timezone') },
    { icon: 'language', title: '语言', value: languages[user.language || 'zh-CN'], field: 'language', click: () => setEdit('language') },
    { icon: 'dns', title: '已授权主机范围', words: '权限 节点', value: scope, page: 'manage-team', click: openTeam },
    { icon: 'password', title: '辰林账号密码', words: '修改密码', value: '验证当前密码后修改', muted: true, field: 'password', click: () => setEdit('password') },
  ]
  const login: Row[] = [
    { icon: 'shield', title: '两步验证', words: '2FA 2SV', sec: '2fa', click: configure,
      badge: <span className={`m-acc-state-pill ${enabled ? 'green' : 'neutral'}`}><Icon name={enabled ? 'check_circle' : 'radio_button_unchecked'} /><span>{enabled ? '已开启 · 点击管理' : '未开启 · 点击启用'}</span></span> },
    { icon: 'pin', title: '安全码（离线可用）', words: '离线验证码 10位', value: '生成 10 位一次性验证码，手机或平板断网也可使用', action: 'm-acc-gen-sec-code', click: () => showFactor('offline'), end: <span className="m-acc-seg-trail"><Icon name="open_in_new" /></span> },
    { icon: 'qr_code_scanner', title: '扫描登录', words: '扫码登录 二维码', value: '扫描电脑端登录二维码，一键授权登录控制台', action: 'm-acc-scan-login', click: () => setScanOpen(true), end: <span className="m-acc-seg-trail"><Icon name="chevron_right" /></span> },
    { icon: 'passkey', title: '通行密钥和生物识别', words: 'Passkey 指纹 面容', value: `${security.data?.passkeys.length ?? 0} 个通行密钥（指纹 / 面容 / Windows Hello）`, action: 'm-acc-manage-passkey', click: () => security.data ? showFactor('passkey') : configure() },
    { icon: 'password', title: '密码', value: '验证当前密码后修改', field: 'password', click: () => setEdit('password') },
    { icon: 'key_off', title: '尽可能跳过密码输入步骤', words: '无密码登录 指纹免密', sec: 'skip-password',
      value: security.data?.skipPasswordEnabled ? '已开启 · 登录优先使用通行密钥 / 生物指纹' : '已关闭 · 绑定通行密钥后可开启',
      click: () => {
        if (!security.data) { configure(); return }
        if (!security.data.skipPasswordEnabled && !security.data.passkeys.length) {
          showFactor('passkey')
          return
        }
        void action.run(async () => {
          await send('/auth/security', { skipPasswordEnabled: !security.data!.skipPasswordEnabled }, 'PATCH')
          reloadSec()
          notify(!security.data!.skipPasswordEnabled ? '已开启跳过密码步骤' : '已关闭跳过密码步骤')
        })
      },
    },
    { icon: 'qr_code_2', title: '身份验证器', words: 'TOTP', value: security.data?.totpEnabled ? '已绑定 TOTP 验证器应用' : '尚未绑定 TOTP 应用', action: 'm-acc-totp', click: () => showFactor('totp') },
    { icon: 'smartphone', title: '客户端登录提示', words: '推送提示 设备提示 数字匹配', value: security.data?.prompt2faEnabled !== false ? `${security.data?.promptDeviceCount ?? 0} 部已登录设备可接收数字匹配提示` : '已关闭 · 点击前往设备管理', page: 'manage-sync', click: devices },
    { icon: 'mark_email_read', title: '邮箱验证码', words: '邮件 2FA', value: security.data?.smtpReady ? (security.data.email2faEnabled ? `已开启 · 发送至 ${security.data.emailHint}` : '未开启 · 点击启用邮箱验证') : '请先在电脑端网页配置邮件发信服务', action: 'm-acc-email-2fa', click: () => security.data ? showFactor('email') : configure() },
    { icon: 'mail_outline', title: '辅助邮箱', value: user.backupEmail || '未设置', field: 'email', click: () => setEdit('backupEmail') },
    { icon: '123', title: '备用验证码', words: '8位 恢复码', value: `${security.data?.backupCodeCount ?? 0} 个可用的 8 位一次性验证码`, action: 'm-acc-show-backup-codes', click: () => security.data ? showFactor('backup') : configure() },
    { icon: 'devices', title: '30 天信任设备', words: '免重登 信任设备', value: `当前共 ${security.data?.trustedDevices.length ?? 0} 台免二次验证设备`, action: 'm-acc-trusted-devices', click: () => security.data ? showFactor('trusted') : configure() },
  ]
  const grouped = deviceGroups(sessions.data ?? [])
  const selected = grouped.find(([label]) => label === category)?.[1]
  const deviceRows: Row[] = grouped.map(([label, group]) => {
    const current = group.some(item => item.current)
    const sample = group.find(item => item.current) || group[0]
    return {
      icon: /Android|iPhone/.test(label) ? 'smartphone' : label === 'iPad' ? 'tablet' : 'laptop_windows',
      title: `${label}上有 ${group.length} 个会话`, words: `设备 ${group.map(item => item.ip).join(' ')}`,
      value: [sample.ip, accountTime(sample.createdAt, user)].join(page === 'sync' ? '\n' : ' · '),
      ...(page === 'security' ? { page: 'manage-sync', click: devices } : {
        action: 'm-acc-sync-inline', click: () => {
          if (group.length > 1) inspect(label)
          else if (current) sync()
          else choose(group)
        },
        end: <span className={`status-pill ${current ? 'ok' : 'primary'}`} style={{ height: 20, fontSize: 10.5 }}>{current ? '当前设备' : `${group.length} 会话`}</span>,
      }),
    }
  })
  const others = sessions.data?.filter(item => !item.current) ?? []
  function sync() {
    void action.run(async () => {
      await refreshAll(true)
      const { serverError } = useApp.getState()
      if (serverError) throw new Error(serverError)
      setLast(new Date().toISOString())
    })
  }
  async function revoke() {
    if (!targets?.length) return
    try {
      for (const session of targets) {
        await send(`/sessions/${segment(session.id)}`, {}, 'DELETE')
        choose(previous => previous?.filter(item => item.id !== session.id))
      }
      notify('已撤销所选会话')
      choose(undefined)
    } finally {
      sessions.reload()
      audit.reload()
    }
  }
  const shieldMatch = searchText(
    query,
    '安全检查 盾牌 建议 两步验证 2FA',
    enabled ? '已开启两步验证 管理登录方式和设备 点击检查已登录设备' : '建议立即开启两步验证 点击为当前账号开启两步验证',
  )
  const auditRows: Row[] = [
    ...(audit.data ?? []).slice(0, 3).map(event => ({
      title: actionNames[event.action] || event.action, words: '安全活动 审计', value: `${accountTime(event.createdAt, user)} · ${event.actor}`, page: 'manage-logs', click: logs,
    })),
    { title: '查看安全性活动', words: '全部日志 审计', page: 'manage-logs', click: logs, end: audit.data && <span className="m-acc-count-pill">{audit.data.length}</span> },
  ]
  const visibleAudit = auditRows.filter(matches)
  const visibleLogin = login.filter(matches)
  const visibleOptions = options.filter(option => searchText(query, ...option))
  const securityDevices: Row[] = [
    ...deviceRows,
    { icon: 'my_location', title: '定位并一键下线异常会话', words: '强制下线 其他会话', action: 'm-acc-revoke-other-sessions', click: () => choose(others) },
    { title: '管理所有设备', words: '设备 会话', page: 'manage-sync', click: devices, end: sessions.data && <span className="m-acc-count-pill">{sessions.data.length}</span> },
  ]
  const visibleSecurityDevices = securityDevices.filter(matches)
  const syncCardMatch = searchText(
    query,
    '账号与主机同步 云同步 同步 刷新 状态',
    last ? '已刷新账号与主机' : '本页暂无记录',
  )
  const visibleSyncDevices = deviceRows.filter(matches)
  const hasSecurityResults =
    shieldMatch ||
    (can(user, 'audit:read') && visibleAudit.length > 0) ||
    visibleLogin.length > 0 ||
    visibleOptions.length > 0 ||
    visibleSecurityDevices.length > 0
  const hasSyncResults = syncCardMatch || visibleSyncDevices.length > 0
  return <>
    <div className="m-acc-page-head">
      <div className="m-acc-page-h1">{titles[page]}</div>
      {page === 'sync' && <div className="m-acc-page-desc">当前自托管实例可同步 Web 控制台和手机端的主机配置与团队权限，您可在此管理登录会话。</div>}
    </div>
    {page === 'profile' && <>
      <ErrorText text={groups.error} retry={groups.reload} />
      {list(profile)}
      {!profile.some(matches) && <p className="muted">没有匹配的个人信息</p>}
    </>}
    {page === 'security' && <>
      {shieldMatch && <button type="button" className="m-acc-shield-card" data-action="m-acc-run-security-check" onClick={() => enabled ? devices() : configure()}>
        <Ripple /><span className={`m-acc-shield-ico ${enabled ? '' : 'warn'}`}><Icon name={enabled ? 'verified_user' : 'gpp_maybe'} /></span>
        <div className="m-acc-seg-body"><div className="m-acc-seg-title">{enabled ? '已开启两步验证' : '建议立即开启两步验证'}</div>
          <div className="m-acc-seg-val muted">{enabled ? '您可以在下方管理登录方式和设备。' : '点击为当前账号开启两步验证。'}</div></div>
      </button>}
      {can(user, 'audit:read') && (!query || visibleAudit.length > 0) && <>
        <Section title="近期安全性活动" />
        <AsyncState value={audit} />
        {list(auditRows, true)}
      </>}
      {(!query || visibleLogin.length > 0) && <>
        <Section title="您的辰林账号登录选项" sub="请务必及时更新这些信息，确保您始终都能访问自己的自托管控制台与服务器集群" />
        {list(login, true)}
      </>}
      {(!query || visibleOptions.length > 0) && <>
        <div className="m-acc-section-head" style={{ paddingTop: 4 }}><div className="m-acc-section-sub">其他登录选项与联系方式</div></div>
        <div className="m-acc-tag-strip">
          {visibleOptions.map(([icon, opt, label]) => <button key={opt} type="button" className="m-acc-outline-tag" data-action="m-acc-add-login-opt" data-opt={opt}
            onClick={() => opt === '辅助联系人' ? setEdit('backupEmail') : security.data ? showFactor('passkey') : configure()}><Icon name={icon} /><span>{label}</span></button>)}
        </div>
      </>}
      {(!query || visibleSecurityDevices.length > 0) && <>
        <Section title="您的设备" sub="您已登录账号的终端与控制会话" />
        <AsyncState value={sessions} />
        {list(securityDevices, true)}
      </>}
      {!!query && !hasSecurityResults && <p className="muted">没有匹配的安全设置</p>}
    </>}
    {page === 'sync' && <>
      {syncCardMatch && <div className="m-acc-seg-group"><div className="m-acc-seg-item static">
        <span className="m-acc-circle-ico blue"><Icon name="hub" /></span>
        <div className="m-acc-seg-body" role="status">
          <div className="m-acc-seg-title">{action.busy ? '同步中...' : action.error ? '上次同步异常' : last ? '已刷新账号与主机' : '账号与主机同步'}</div>
          <div className="m-acc-seg-val muted">上次同步：{last ? accountTime(last, user) : '本页暂无记录'}</div>
        </div>
        <Button icon="cloud_sync" data-action="m-acc-sync-inline" disabled={action.busy} onClick={sync}>同步</Button>
      </div></div>}
      <ErrorText text={action.error} retry={sync} />
      {(!query || visibleSyncDevices.length > 0) && <>
        <Section title="已登录设备" sub="点击任一设备分组可触发立即同步或下线旧会话" />
        <AsyncState value={sessions} />
        {list(deviceRows, true)}
      </>}
      {!!query && !hasSyncResults && <p className="muted">没有匹配的设备或同步项</p>}
    </>}
    {edit && <MobileProfileEdit field={edit} close={() => setEdit(undefined)} />}
    {scanOpen && <QrScanDialog onClose={() => setScanOpen(false)} />}
    {factor === 'hub' && <TwoFactorHub onClose={() => { showFactor(null); reloadSec() }} />}
    {factor === 'totp' && <TwoFactor onClose={() => showFactor(null)} onChanged={reloadSec} />}
    {factor === 'offline' && <OfflineCodeDialog email={user.email} allowRotate onClose={() => showFactor(null)} />}
    {factor === 'passkey' && security.data && <PasskeyManager overview={security.data} onChanged={reloadSec} onClose={() => showFactor(null)} />}
    {factor === 'backup' && security.data && <BackupCodesDialog overview={security.data} onChanged={reloadSec} onClose={() => showFactor(null)} />}
    {factor === 'email' && security.data && <Email2FADialog overview={security.data} onChanged={reloadSec} onClose={() => showFactor(null)} />}
    {factor === 'trusted' && security.data && <TrustedDevicesDialog devices={security.data.trustedDevices} onChanged={reloadSec} onClose={() => showFactor(null)} />}
    {help && <Panel title={help.title} kind="dialog" onClose={() => explain(undefined)}>
      <div className="panel-body stack"><p>{help.text}</p></div>
      <footer className="actions"><Button variant="text" onClick={() => explain(undefined)}>关闭</Button>
        {page === 'security' && <Button onClick={() => { explain(undefined); enabled ? devices() : configure() }}>{enabled ? '检查登录设备' : '设置两步验证'}</Button>}
      </footer>
    </Panel>}
    {selected && <Panel title={`${category}会话`} kind="dialog" onClose={() => inspect('')}>
      <div className="panel-body stack">
        {selected.map(session => <div key={session.id} className="card stack">
          <p style={{ overflowWrap: 'anywhere' }}>{session.device}</p>
          <p>{session.ip} · {accountTime(session.createdAt, user)}</p>
          {session.current ? <Button onClick={() => { inspect(''); sync() }}>同步当前设备</Button>
            : <Button variant="outline" onClick={() => choose([session])}>撤销会话</Button>}
        </div>)}
      </div>
    </Panel>}
    {targets && (targets.length ? <Confirm title="撤销设备会话" confirm="确认撤销" onClose={() => choose(undefined)} onConfirm={revoke}>
      <p>以下设备将需要重新登录，当前会话保留：</p>
      {targets.map(session => <p key={session.id}>{session.device} · {session.ip} · {accountTime(session.createdAt, user)}</p>)}
    </Confirm> : <Panel title="其他设备会话" kind="dialog" onClose={() => choose(undefined)}>
      <div className="panel-body stack"><AsyncState value={sessions} />{sessions.data && !others.length && <p>没有其他可撤销的会话。</p>}</div>
      <footer className="actions">
        {others.length > 0 && <Button onClick={() => choose(others)}>查看其他会话</Button>}
        <Button onClick={() => { choose(undefined); devices() }}>管理所有设备</Button>
      </footer>
    </Panel>)}
  </>
}
