import { useEffect, useRef, useState } from 'react'
import { connect, message, query, segment } from '../../api/client'
import type { Container } from '../../api/types'
import { useMobile } from '../../api/hooks'
import { Copy, ErrorText } from '../../components/Common'
import { Button, Field, Toggle } from '../../components/md'

function parseLine(raw: string) {
  let line = raw
  let level = ''
  // Docker 的时间戳前缀与应用自身输出的 JSON 分开解析。
  const prefixed = /^(\d{4}-\d{2}-\d{2}T\S+)\s+(\{.*\})$/.exec(raw)
  if (prefixed || raw.startsWith('{')) {
    try {
      const json = JSON.parse(prefixed?.[2] ?? raw)
      level = String(json.level ?? json.severity ?? '')
      const body = json.message ?? json.msg
      if (typeof body === 'string')
        line = [json.time ?? json.timestamp ?? prefixed?.[1], level, body].filter(Boolean).join(' ')
    } catch {
      /* 普通文本也可能以左括号开头。 */
    }
  }
  const key = level || line
  const tone = /\b(error|fatal|panic|err)\b/i.test(key)
    ? 'critical'
    : /\b(warn|warning)\b/i.test(key)
      ? 'warning'
      : /\b(debug|trace)\b/i.test(key)
        ? 'subtle'
        : 'success'
  return { line, tone }
}
export function Logs({ item }: { item: Container }) {
  const mobile = useMobile()
  const [tools, showTools] = useState(false)
  const [lines, setLines] = useState<ReturnType<typeof parseLine>[]>([])
  const [error, setError] = useState('')
  const [filter, search] = useState('')
  const [follow, setFollow] = useState(true)
  const [attempt, retry] = useState(0)
  const view = useRef<HTMLPreElement>(null)
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const decoder = new TextDecoder()
    let remaining = ''
    let frame = 0
    let waiting: ReturnType<typeof parseLine>[] = []
    setError('')
    setLines([])
    function append(values: string[]) {
      waiting.push(...values.filter(Boolean).map(parseLine))
      if (frame) return
      frame = requestAnimationFrame(() => {
        const batch = waiting
        waiting = []
        frame = 0
        setLines((previous) => [...previous, ...batch].slice(-1500))
      })
    }
    async function start() {
      try {
        const ws = await connect(
          `docker/${segment(item.id)}/logs?${query({ serverId: item.serverId })}`,
          signal,
        )
        ws.onmessage = (event) => {
          if (signal.aborted) return
          const text = typeof event.data === 'string'
          const body = text ? event.data : decoder.decode(event.data, { stream: true })
          const parts = (remaining + body).split(/\r?\n/)
          remaining = text ? '' : (parts.pop() ?? '')
          append(parts)
        }
        ws.onclose = (event) => {
          if (signal.aborted) return
          append([remaining + decoder.decode()])
          setError(event.reason || '日志流已断开')
        }
      } catch (failure) {
        if (!signal.aborted) setError(message(failure))
      }
    }
    void start()
    return () => {
      controller.abort()
      cancelAnimationFrame(frame)
    }
  }, [item.id, item.serverId, attempt])
  useEffect(() => {
    if (follow && view.current) view.current.scrollTop = view.current.scrollHeight
  }, [lines, follow, filter])
  if (!mobile)
    return (
      <>
        <div className="dk-detail-card-head">
          <div className="dk-detail-card-title-group">
            <span className="dk-detail-card-title">实时日志</span>
            <span className="dk-detail-card-meta">stdout / stderr · {lines.length} 条</span>
          </div>
          <div className="inline">
            <button className="dk-mini-btn" onClick={() => showTools(!tools)}>
              筛选
            </button>
            <Copy value={lines.map((entry) => entry.line).join('\n')} label="复制完整原始日志" />
          </div>
        </div>
        {tools && (
          <div className="row">
            <Field type="search" label="筛选日志" value={filter} onValue={search} />
            <Toggle label="自动滚动" checked={follow} onChange={setFollow} />
            <Button variant="text" onClick={() => setLines([])}>
              清屏
            </Button>
          </div>
        )}
        <ErrorText text={error} retry={() => retry((value) => value + 1)} />
        <pre ref={view} className="dk-log-panel log-stream" role="log" aria-label="实时容器日志">
          {!lines.length && <span className="dk-log-row">等待日志输出…</span>}
          {lines
            .filter((entry) => entry.line.toLowerCase().includes(filter.toLowerCase()))
            .map(({ line, tone }, index) => {
              const match =
                /^(\d{4}-\d\d-\d\dT(\d\d:\d\d:\d\d(?:\.\d{1,3})?)\S*)\s+\[?(info|warn|debug|error|fatal|panic|trace|err)\]?\s+(.+)$/i.exec(
                  line,
                )
              const body = match?.[4] ?? line
              const prefix = `[${item.name}] `
              const text = match && body.startsWith(prefix) ? body.slice(prefix.length) : body
              const level = { critical: 'err', warning: 'warn', success: 'info', subtle: 'debug' }[tone]
              return (
                <span key={index} className={`dk-log-row ${match ? '' : 'is-raw'}`}>
                  {match && (
                    <span className="dk-log-meta">
                      <span className="dk-log-time mono" title={match[1]}>
                        {match[2]}
                      </span>
                      <span className={`dk-log-level is-${level} mono`}>{match[3].toUpperCase()}</span>
                    </span>
                  )}
                  <span className={`dk-log-msg mono ${tone}`} title={line}>{text}</span>
                </span>
              )
            })}
        </pre>
      </>
    )
  return (
    <div className="stack">
      <Field type="search" label="筛选日志" value={filter} onValue={search} autoComplete="off" />
      <div className="spread">
        <Toggle label="自动滚动" checked={follow} onChange={setFollow} />
        <Button variant="text" onClick={() => setLines([])}>
          清屏
        </Button>
      </div>
      <ErrorText text={error} retry={() => retry((value) => value + 1)} />
      <pre className="log-stream" ref={view} role="log" aria-label="实时容器日志">
        {!lines.length && <span className="subtle">等待日志输出…</span>}
        {lines
          .filter((entry) => entry.line.toLowerCase().includes(filter.toLowerCase()))
          .map((entry, index) => (
            <span className={entry.tone} key={index}>
              {entry.line}
              {'\n'}
            </span>
          ))}
      </pre>
    </div>
  )
}
