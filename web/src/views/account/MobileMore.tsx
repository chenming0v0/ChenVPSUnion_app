import '@material/web/list/list.js'
import '@material/web/list/list-item.js'
import '@material/web/divider/divider.js'
import { Fragment } from 'react'
import { useAction, useRemote } from '../../api/hooks'
import type { AccessList, AuditEntry, Token, User } from '../../api/types'
import { ErrorText } from '../../components/Common'
import { Icon } from '../../components/md'
import { navigate, refreshAll, useRevision, type Page } from '../../stores/app'
import { useAllowed } from './Account'

declare module 'react' {
  namespace JSX {
    interface IntrinsicElements {
      'md-list': HTMLAttributes<HTMLElement>
      'md-list-item': HTMLAttributes<HTMLElement> & { type: 'button'; disabled?: boolean; key?: string }
      'md-divider': HTMLAttributes<HTMLElement> & { inset?: boolean }
    }
  }
}
export default function MobileMore() {
  const allowed = useAllowed()
  const revision = useRevision()
  const members = useRemote<AccessList<User>>(allowed('team') ? '/members' : null, revision).data?.items
  const tokens = useRemote<AccessList<Token>>(allowed('tokens') ? '/tokens' : null, revision).data?.items
  const audit = useRemote<AuditEntry[]>(allowed('logs') ? '/audit' : null, revision).data
  const action = useAction()
  const suspended = members?.filter((user) => user.status === 'paused').length
  const links: [Page, string, string, string][] = [
    [
      'team',
      'groups',
      '团队成员与主机权限',
      members
        ? `共 ${members.length} 名成员${suspended ? ` · ${suspended} 已暂停` : ''} · 与账号管理复用同一视图`
        : '管理成员与主机范围',
    ],
    [
      'tokens',
      'key',
      'API Tokens & 权限范围',
      tokens
        ? `共 ${tokens.length} 枚（${tokens.filter((token) => token.status === 'active').length} 运行中）· 负责人/范围/暂停/吊销`
        : '负责人/范围/暂停/吊销',
    ],
    ['logs', 'history', '操作日志 (Logs)', audit ? `已审计 ${audit.length} 条记录` : '查看审计记录'],
    ['more', 'cloud_sync', '立即云同步', action.busy ? '正在同步…' : '刷新主机与账号数据'],
  ]
  return (
    <>
      <div className="m-list-card has-leading-icon">
        <md-list>
          {links
            .filter(([page]) => allowed(page))
            .map(([page, icon, title, sub], index) => (
              <Fragment key={page}>
                {index > 0 && <md-divider inset />}
                <md-list-item
                  type="button"
                  disabled={page === 'more' && action.busy}
                  onClick={() => (page === 'more' ? void action.run(() => refreshAll()) : navigate(page))}
                >
                  <Icon slot="start" name={icon} />
                  <div slot="headline">{title}</div>
                  <div slot="supporting-text">{sub}</div>
                  <Icon slot="end" name="chevron_right" />
                </md-list-item>
              </Fragment>
            ))}
        </md-list>
      </div>
      <ErrorText text={action.error} />
    </>
  )
}
