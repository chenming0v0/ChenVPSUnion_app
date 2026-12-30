import { HostNoteLines } from './HostNoteLines'
import { HostNoteHeader } from './HostNoteHeader'
import { useEffect, useState } from 'react'
import { message, query, RequestError, segment, send } from '../../api/client'
import { useAction, useMobile, useRemote } from '../../api/hooks'
import { can } from '../../api/permissions'
import type { Host, Note } from '../../api/types'
import { AsyncState, Confirm, Copy, Empty, ErrorText, PageTitle } from '../../components/Common'
import { searchText, time } from '../../components/format'
import { Button, Field, Icon, IconButton, Select } from '../../components/md'
import { android, offline, type OfflineData } from '../../platform/native'
import { boot, navigate, notify, updateCache, useApp, useProfile, useRevision, useServers } from '../../stores/app'
import { NoteForm } from './NoteForm'
import { OfflineCodeDialog } from '../account/Security'
import './notes.css'
import './host-note-card.css'

interface NoteListProps {
  items: Note[]
  hosts: Host[]
  serverId?: string
  noteId?: string
  desktopHost?: boolean
  writable?: boolean
  reload?: () => void
}
function NoteList({ items, hosts, serverId, noteId, desktopHost, writable, reload }: NoteListProps) {
  const [search, setSearch] = useState('')
  const [category, filter] = useState('')
  const [host, choose] = useState(serverId ?? '')
  const [edit, setEdit] = useState<Note | 'new' | null>(null)
  const [removing, remove] = useState<Note | null>(null)
  const [open, expand] = useState(noteId)
  const target = useApp((state) => state.target)
  const action = useAction()
  const list = items.filter((item) => !item.deletedAt)
  const categories = [...new Set(list.map((item) => item.category).filter(Boolean))]
  const filtered = list
    .filter(
      (item) =>
        (!host || host === item.serverId) &&
        (!category || category === item.category) &&
        searchText(search, item.title, item.content, item.category),
    )
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
  useEffect(() => {
    if (!noteId) return
    setSearch('')
    filter('')
    choose(serverId ?? '')
    expand(noteId)
    const frame = requestAnimationFrame(() =>
      document.getElementById(`note-${noteId}`)?.scrollIntoView({ block: 'center' }),
    )
    return () => cancelAnimationFrame(frame)
  }, [noteId, serverId, target])
  function changed() {
    reload?.()
    const user = useApp.getState().profile?.user
    if (android && user) void updateCache(user)
  }
  async function update(note: Note, deleting = false) {
    const { serverId, title, content, category, pinned, version } = note
    const path = `/notes/${segment(note.id)}`
    try {
      if (deleting) await send(`${path}?version=${version}`, {}, 'DELETE')
      else await send(path, { serverId, title, content, category, pinned: !pinned, version }, 'PUT')
      remove(null)
      changed()
      notify(deleting ? '已删除备忘' : pinned ? '已取消置顶' : '已置顶')
    } catch (error) {
      if (error instanceof RequestError && error.status === 409) {
        reload?.()
        remove(null)
        action.setError('备忘已发生变化，已重新获取最新记录，请核对后重试。')
        return
      }
      throw error
    }
  }
  function clear() {
    setSearch('')
    filter('')
    choose(serverId ?? '')
  }
  const filters = (
    (!serverId || !!list.length || !!search || !!category) && (
      <div className="note-filter">
        <Field
          label="搜索备忘"
          value={search}
          onValue={setSearch}
          type="search"
          placeholder="标题、分类或正文"
          autoComplete="off"
        />
        {!serverId && (
          <Select label="主机" value={host} onValue={choose}>
            <option value="">全部主机</option>
            {hosts.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </Select>
        )}
        <Select label="分类" value={category} onValue={filter}>
          <option value="">全部分类</option>
          {categories.map((value) => (
            <option key={value}>{value}</option>
          ))}
        </Select>
      </div>
    )
  )
  return (
    <div className={`stack notes${serverId ? ' host-notes' : ''}`}>
      {serverId ? (
        <HostNoteHeader
          name={hosts.find(item => item.id === serverId)?.name || '本机'}
          count={filtered.length}
          desktop={!!desktopHost}
          create={writable && hosts.length ? () => setEdit('new') : undefined}
        />
      ) : (
        <div className="spread">
          <h3>全部备忘 · {filtered.length}</h3>
          {writable && (
            <Button variant="primary" icon="edit_note" disabled={!hosts.length} onClick={() => setEdit('new')}>
              写备忘
            </Button>
          )}
        </div>
      )}
      {!serverId && filters}
      <ErrorText text={action.error} />
      {filtered.map((note) => (
        <article className={serverId ? `nc-card note${desktopHost ? '' : ' is-mobile'}` : 'card note'} key={note.id} id={`note-${note.id}`}>
          <div className={serverId ? 'nc-head' : 'inline'}>
            <button
              type="button"
              className={serverId ? 'nc-title-group grow' : 'inline grow note-title'}
              aria-expanded={open === note.id}
              onClick={() => expand(open === note.id ? undefined : note.id)}
            >
              {serverId ? <>
                <span className={`status-pill ${/密码|密钥|凭证/.test(note.category || '') ? 'warn' : 'neutral'}`}>{note.category || '未分类'}</span>
                {note.pinned && <Icon name="push_pin" />}
                <span className="nc-title break">{note.title}</span>
              </> : <>
                <Icon name={note.pinned ? 'push_pin' : 'description'} />
                <span className="grow break">
                  <strong>{note.title}</strong>
                  <span className="note-meta">
                    {hosts.find((item) => item.id === note.serverId)?.name || note.serverId} ·{' '}
                    {note.category || '未分类'} · {time(note.updatedAt, true)}
                  </span>
                </span>
                <Icon name={open === note.id ? 'expand_less' : 'expand_more'} />
              </>}
            </button>
            <Copy value={note.content} label={`复制备忘 ${note.title}`} />
          </div>
          {serverId && open !== note.id && (
            <HostNoteLines key={`${note.id}-${note.version}`} content={note.content} onExpand={() => expand(note.id)} />
          )}
          {open === note.id && <pre>{note.content}</pre>}
          {serverId && <div className="nc-foot">
            <span className="mono">{time(note.updatedAt, true)}</span>
            <button type="button" className="nc-text-btn" aria-expanded={open === note.id}
              onClick={() => expand(open === note.id ? undefined : note.id)}>
              <Icon name={open === note.id ? 'visibility_off' : 'visibility'} />{open === note.id ? '隐藏正文' : '查看正文'}
            </button>
          </div>}
          {writable && open === note.id && (
            <div className="actions">
              <IconButton icon="delete" label="删除备忘" onClick={() => remove(note)} />
              <Button variant="text" disabled={action.busy} onClick={() => void action.run(() => update(note))}>
                {note.pinned ? '取消置顶' : '置顶'}
              </Button>
              <Button icon="edit" onClick={() => setEdit(note)}>
                编辑
              </Button>
            </div>
          )}
        </article>
      ))}
      {!filtered.length && (
        <Empty title={list.length ? '没有匹配的备忘' : '暂无备忘'} icon="description">
          {!!list.length && <Button onClick={clear}>清空筛选</Button>}
        </Empty>
      )}
      {serverId && filters}
      {edit && (
        <NoteForm
          hosts={hosts}
          note={edit === 'new' ? undefined : edit}
          serverId={serverId}
          onClose={() => setEdit(null)}
          saved={() => {
            setEdit(null)
            clear()
            changed()
          }}
          reload={() => reload?.()}
        />
      )}
      {removing && (
        <Confirm
          title="删除备忘"
          confirm="确认删除"
          onClose={() => remove(null)}
          onConfirm={() => update(removing, true)}
        >
          <p>将删除「{removing.title}」及其离线副本。</p>
        </Confirm>
      )}
    </div>
  )
}

export function Notes({ serverId, noteId }: { serverId?: string; noteId?: string }) {
  const mobile = useMobile()
  const { user } = useProfile()
  const servers = useServers()
  const directory = useRemote<Host[]>(can(user, 'server:read') ? null : '/servers/directory', useRevision())
  const hosts = directory.data ?? servers
  const notes = useRemote<Note[]>(`/notes?${query({ serverId: serverId ?? '' })}`, useRevision())
  return (
    <section className={serverId ? 'stack' : 'page'}>
      {!serverId && <PageTitle title="备忘录与密码本" back={mobile ? () => navigate('more') : undefined} />}
      <AsyncState value={directory} />
      <AsyncState value={notes} />
      {notes.data && (
        <NoteList
          key={serverId}
          items={notes.data}
          hosts={hosts}
          noteId={noteId}
          desktopHost={!mobile && !!serverId}
          serverId={serverId}
          writable={can(user, 'notes:all')}
          reload={notes.reload}
        />
      )}
    </section>
  )
}

export function OfflineNotes() {
  const [data, setData] = useState<OfflineData | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [showCode, setShowCode] = useState(false)
  useEffect(() => {
    let active = true
    function hide() {
      if (document.hidden) setData(null)
    }
    function retry() {
      void boot()
    }
    document.addEventListener('visibilitychange', hide)
    window.addEventListener('online', retry)
    setLoading(true)
    offline
      .read()
      .then((result) => {
        if (active && !document.hidden) setData(result)
      })
      .catch((failure) => {
        if (active) setError(message(failure))
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
      document.removeEventListener('visibilitychange', hide)
      window.removeEventListener('online', retry)
    }
  }, [])
  return (
    <main className="offline-view page">
      <PageTitle title="离线备忘" subtitle="只读 · 设备加密缓存">
        <Button variant="outline" icon="pin" onClick={() => setShowCode(true)}>
          离线安全码
        </Button>
        <Button icon="refresh" onClick={() => void boot()}>
          重新连接
        </Button>
      </PageTitle>
      {data ? (
        <NoteList items={data.items ?? []} hosts={data.directory ?? []} />
      ) : (
        <Empty icon="lock" title={loading ? '正在解锁' : '备忘已锁定'}>
          <ErrorText text={error} />
          <Button
            disabled={loading}
            onClick={async () => {
              setLoading(true)
              try {
                setData(await offline.read())
              } catch (failure) {
                setError(message(failure))
              } finally {
                setLoading(false)
              }
            }}
          >
            解锁查看
          </Button>
        </Empty>
      )}
      {showCode && <OfflineCodeDialog onClose={() => setShowCode(false)} />}
    </main>
  )
}
