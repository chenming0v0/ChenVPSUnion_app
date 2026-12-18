import { useState } from 'react'
import { RequestError, segment, send } from '../../api/client'
import { useAction } from '../../api/hooks'
import type { Host, Note } from '../../api/types'
import { ErrorText, Panel } from '../../components/Common'
import { Button, Field, Select, Submit } from '../../components/md'
import { notify } from '../../stores/app'

interface FormProps {
  note?: Note
  serverId?: string
  hosts: Host[]
  onClose: () => void
  saved: () => void
  reload: () => void
}
export function NoteForm({ note, hosts, serverId, onClose, saved, reload }: FormProps) {
  const [host, choose] = useState(note?.serverId ?? serverId ?? '')
  const [title, setTitle] = useState(note?.title ?? '')
  const [category, setCategory] = useState(note?.category ?? '')
  const [content, setContent] = useState(note?.content ?? '')
  const [pinned, pin] = useState(note?.pinned ?? false)
  const [conflict, setConflict] = useState(false)
  const action = useAction()
  async function save() {
    const data = { serverId: host, title: title.trim(), content, category: category.trim(), pinned }
    try {
      if (note) await send(`/notes/${segment(note.id)}`, { ...data, version: note.version }, 'PUT')
      else await send('/notes', data)
    } catch (error) {
      if (error instanceof RequestError && error.status === 409) {
        setConflict(true)
        throw new Error('备忘已被修改。请复制需保留的内容，再载入最新记录。')
      }
      throw error
    }
    saved()
    notify('已保存备忘')
  }
  return (
    <Panel title={note ? '编辑备忘' : '写备忘'} onClose={onClose} busy={action.busy}>
      <form
        className="panel-form"
        onSubmit={(event) => {
          event.preventDefault()
          void action.run(save)
        }}
        autoComplete="off"
      >
        <div className="panel-body stack">
          <Select required label="所属主机" value={host} onValue={choose} disabled={!!note || !!serverId}>
            <option value="">选择主机</option>
            {hosts.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name} · {item.ip}
              </option>
            ))}
          </Select>
          <Field data-focus="" label="标题" required value={title} onValue={setTitle} />
          <Field
            label="分类"
            list="categories"
            value={category}
            onValue={setCategory}
            placeholder="选择或输入分类"
          />
          <datalist id="categories">
            <option value="凭据" />
            <option value="部署" />
            <option value="运维" />
          </datalist>
          <label className="field">
            <span>正文</span>
            <textarea
              required
              rows={10}
              value={content}
              spellCheck={false}
              autoCapitalize="none"
              onChange={(event) => setContent(event.target.value)}
            />
          </label>
          <label className="check">
            <input type="checkbox" checked={pinned} onChange={(event) => pin(event.target.checked)} />
            置顶备忘
          </label>
        </div>
        <footer className="stack">
          <ErrorText text={action.error} />
          <div className="actions">
            <Button variant="text" disabled={action.busy} onClick={onClose}>
              取消
            </Button>
            {conflict ? (
              <Button
                onClick={() => {
                  reload()
                  onClose()
                }}
              >
                载入最新记录
              </Button>
            ) : (
              <Submit busy={action.busy} disabled={!title.trim() || !host}>
                保存备忘
              </Submit>
            )}
          </div>
        </footer>
      </form>
    </Panel>
  )
}
