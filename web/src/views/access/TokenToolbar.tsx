import { useState } from 'react'
import { message, request, segment, send } from '../../api/client'
import { useAction } from '../../api/hooks'
import type { AccessList, Token } from '../../api/types'
import { Confirm, ErrorText, Panel } from '../../components/Common'
import { Button, Icon } from '../../components/md'
import { notify } from '../../stores/app'

export type TokenAction = '暂停' | '恢复' | '永久吊销'

export async function changeToken(id: string, action: TokenAction) {
  const path = `/tokens/${segment(id)}`
  if (action === '永久吊销') await send(path, {}, 'DELETE')
  else await send(path, { status: action === '暂停' ? 'paused' : 'active' }, 'PATCH')
}

export function ApiCheck({ mobile = false, full = false }: { mobile?: boolean; full?: boolean }) {
  const [open, setOpen] = useState(false)
  const [result, setResult] = useState('')
  const action = useAction()
  async function check() {
    setResult('')
    const start = performance.now()
    const data = await request<AccessList<Token>>('/tokens')
    setResult(`请求成功 · ${Math.round(performance.now() - start)} ms · ${data.items.length} 枚令牌`)
  }
  return (
    <>
      <button
        type="button"
        className={`m3-tool-btn outlined${mobile ? ' sm' : ''}${full ? ' full' : ''}`}
        onClick={() => setOpen(true)}
      >
        <Icon name="api" />
        <span>API 调试</span>
      </button>
      {open && (
        <Panel
          title="API 调试"
          kind="dialog"
          busy={action.busy}
          onClose={() => {
            setOpen(false)
            action.setError('')
            setResult('')
          }}
        >
          <div className="panel-body stack">
            <code>GET /api/v1/tokens</code>
            <p>
              使用当前登录账号只读查询令牌列表，仅显示请求耗时与数量。此操作不验证单枚令牌，也不需要输入密钥。
            </p>
            {result && <p role="status">{result}</p>}
            <ErrorText text={action.error} />
          </div>
          <footer className="actions">
            <Button variant="primary" disabled={action.busy} onClick={() => void action.run(check)}>
              发送请求
            </Button>
          </footer>
        </Panel>
      )}
    </>
  )
}

export function TokenActions({
  selected,
  create,
  done,
  mobile = false,
}: {
  selected: Token[]
  create: () => void
  done: (remaining: string[]) => void
  mobile?: boolean
}) {
  const [batch, setBatch] = useState<{ action: '暂停' | '永久吊销'; items: Token[] } | null>(null)
  const [manualCopy, setManualCopy] = useState('')
  const active = selected.filter((token) => token.status === 'active')
  const revocable = selected.filter((token) => token.status !== 'revoked')
  async function copyIds() {
    const ids = selected.map(({ id }) => id).join('\n')
    try {
      await navigator.clipboard.writeText(ids)
      notify(`已复制 ${selected.length} 个 Token ID，不含密钥`)
    } catch {
      setManualCopy(ids)
    }
  }
  async function apply() {
    if (!batch) return
    const { items, action } = batch
    // Each request has its own permission check and audit record. Stop on the first failure.
    for (const [i, item] of items.entries()) {
      try {
        await changeToken(item.id, action)
      } catch (error) {
        done(items.slice(i).map(({ id }) => id))
        setBatch(null)
        notify(`已${action} ${i}/${items.length} 项，处理 ${item.name} 时停止：${message(error)}`)
        return
      }
    }
    done([])
    setBatch(null)
    notify(`已${action} ${items.length} 枚令牌`)
  }
  const dialogs = (
    <>
      {manualCopy && (
        <Panel kind="dialog" title="复制所选 Token ID" onClose={() => setManualCopy('')}>
          <div className="panel-body stack">
            <p>无法写入剪贴板。请手动复制以下令牌标识，不含密钥。</p>
            <textarea
              aria-label="所选 Token ID"
              data-focus
              readOnly
              rows={6}
              value={manualCopy}
              onFocus={(event) => event.currentTarget.select()}
            />
          </div>
        </Panel>
      )}
      {batch && (
        <Confirm
          title={`${batch.action}所选令牌`}
          confirm={`确认${batch.action}`}
          danger={batch.action === '永久吊销'}
          onClose={() => setBatch(null)}
          onConfirm={apply}
        >
          <p>
            已选 {selected.length} 项，将{batch.action}以下 {batch.items.length} 枚令牌：
          </p>
          {batch.items.map((token) => (
            <p key={token.id}>
              {token.name} · {token.owner} · {token.task || token.purpose}
            </p>
          ))}
          <p>
            {batch.action === '永久吊销'
              ? '关联任务将永久失去访问权限，此操作不可恢复。'
              : '关联任务将暂时失去访问权限，稍后可恢复。'}
          </p>
        </Confirm>
      )}
    </>
  )
  if (mobile) {
    return (
      <>
        <div className="m3-m-tools-grid">
          <button
            type="button"
            className="m3-tool-btn tonal sm"
            aria-label="签发新 Token"
            onClick={create}
          >
            <Icon name="add" />
            <span>签发令牌</span>
          </button>
          <button
            type="button"
            className="m3-tool-btn outlined sm"
            title="仅复制所选 Token ID，不含密钥"
            disabled={!selected.length}
            onClick={copyIds}
          >
            <Icon name="content_copy" />
            <span>复制所选{selected.length ? ` (${selected.length})` : ''}</span>
          </button>
        </div>
        <div className="m3-m-tools-grid">
          <button
            type="button"
            className="m3-tool-btn outlined sm"
            disabled={!active.length}
            onClick={() => setBatch({ action: '暂停', items: active })}
          >
            <Icon name="pause_circle" />
            <span>暂停所选</span>
          </button>
          <button
            type="button"
            className="m3-tool-btn danger sm"
            disabled={!revocable.length}
            onClick={() => setBatch({ action: '永久吊销', items: revocable })}
          >
            <Icon name="block" />
            <span>吊销所选</span>
          </button>
        </div>
        <div className="m3-m-tools-grid">
          <ApiCheck mobile full />
        </div>
        {dialogs}
      </>
    )
  }
  return (
    <div className="m3-mgmt-toolbar-left">
      <button type="button" className="m3-tool-btn primary" aria-label="签发新 Token" onClick={create}>
        <Icon name="add" />
        签发令牌
      </button>
      <button
        type="button"
        className="m3-tool-btn tonal"
        title="仅复制所选 Token ID，不含密钥"
        disabled={!selected.length}
        onClick={copyIds}
      >
        <Icon name="content_copy" />
        复制所选{selected.length ? ` (${selected.length})` : ''}
      </button>
      <button
        type="button"
        className="m3-tool-btn outlined"
        disabled={!active.length}
        onClick={() => setBatch({ action: '暂停', items: active })}
      >
        <Icon name="pause_circle" />
        暂停所选
      </button>
      <button
        type="button"
        className="m3-tool-btn danger"
        disabled={!revocable.length}
        onClick={() => setBatch({ action: '永久吊销', items: revocable })}
      >
        <Icon name="block" />
        吊销所选
      </button>
      <ApiCheck />
      {dialogs}
    </div>
  )
}

export function TokenPager({
  current,
  total,
  size,
  selected,
  go,
  resize,
}: {
  current: number
  total: number
  size: number
  selected: number
  go: (page: number) => void
  resize: (size: number) => void
}) {
  const pages = Math.max(1, Math.ceil(total / size))
  return (
    <footer className="m3-mgmt-foot">
      <div className="m3-mgmt-foot-left">
        <span>
          显示第 {total ? (current - 1) * size + 1 : 0} - {Math.min(current * size, total)} 条，共 {total} 条
        </span>
        {!!selected && <span className="status-pill primary">已选 {selected} 项</span>}
      </div>
      <div className="m3-mgmt-foot-right">
        <button
          className="m3-page-btn"
          disabled={current <= 1}
          aria-label="上一页"
          onClick={() => go(current - 1)}
        >
          <Icon name="chevron_left" />
        </button>
        {Array.from({ length: pages }, (_, i) => i + 1).map((n) => (
          <button
            key={n}
            className={`m3-page-btn${current === n ? ' active' : ''}`}
            aria-current={current === n ? 'page' : undefined}
            onClick={() => go(n)}
          >
            {n}
          </button>
        ))}
        <button
          className="m3-page-btn"
          disabled={current >= pages}
          aria-label="下一页"
          onClick={() => go(current + 1)}
        >
          <Icon name="chevron_right" />
        </button>
        <span className="m3-select-wrap">
          <select
            className="m3-tool-select m3-page-size-select"
            aria-label="每页条数"
            value={size}
            onChange={(event) => resize(Number(event.target.value))}
          >
            {[10, 20, 50].map((n) => (
              <option key={n} value={n}>
                每页 {n} 条
              </option>
            ))}
          </select>
          <Icon name="expand_more" />
        </span>
      </div>
    </footer>
  )
}
