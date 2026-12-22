import { useEffect, useRef, useState } from 'react'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import '@xterm/xterm/css/xterm.css'
import { connect, message } from '../../api/client'
import { Button } from '../../components/md'
import { changeTab, rememberSsh, useTerminal, type Tab } from '../../stores/terminal'
import { notify, useProfile } from '../../stores/app'

export type Modifier = 'Ctrl' | 'Alt' | null
export interface InputControl {
  send: (text: string) => void
  focus: () => void
}
export const inputs = new Map<number, InputControl>()
const encoder = new TextEncoder()

export function Pane({
  tab,
  visible,
  modifier,
  resetModifier,
}: {
  tab: Tab
  visible: boolean
  modifier: Modifier
  resetModifier: () => void
}) {
  const pending = useRef<Modifier>(null)
  pending.current = visible ? modifier : null
  const ref = useRef<HTMLDivElement>(null)
  const runtime = useRef<{ terminal: Terminal; fit: FitAddon } | null>(null)
  const { fontSize } = useProfile().settings
  useEffect(()=>useTerminal.subscribe((state,previous)=>{
    if (state.current===tab.id && state.clearRequest!==previous.clearRequest) runtime.current?.terminal.clear()
  }),[tab.id])
  const [error, setError] = useState('')
  const { id, path, attempt, hostId } = tab
  const active = useRef(visible)
  active.current = visible
  useEffect(() => {
    const node = ref.current!
    const controller = new AbortController()
    const { signal } = controller
    let socket: WebSocket | undefined
    setError('')
    const terminal = new Terminal({
      cursorBlink: true,
      cursorStyle: 'block',
      scrollback: 4000,
      fontFamily: '"Roboto Mono", Consolas, monospace',
      fontSize: fontSize || 14,
      lineHeight: 1.22,
      allowProposedApi: false,
      theme: {
        background: '#0c0e13',
        foreground: '#e2e2e9',
        cursor: '#a8c7fa',
        selectionBackground: '#3a4458',
        green: '#6dd58c',
        red: '#f2b8b5',
        blue: '#a8c7fa',
      },
    })
    const fit = new FitAddon()
    runtime.current = { terminal, fit }
    terminal.loadAddon(fit)
    terminal.open(node)
    const resize = () => {
      if (node.clientWidth && node.clientHeight) fit.fit()
    }
    resize()
    void document.fonts.load(`${fontSize || 14}px "Roboto Mono"`).then(() => {
      if (!signal.aborted) resize()
    })
    const observer = new ResizeObserver(resize)
    observer.observe(node)
    const sendBytes = (bytes: Uint8Array<ArrayBuffer>) => {
      if (socket?.readyState !== WebSocket.OPEN) return
      // 控制端每帧上限为 256 KiB，长文本粘贴分批写入 PTY 字节流。
      const chunk = 64 * 1024
      for (let offset = 0; offset < bytes.length; offset += chunk) {
        socket.send(bytes.subarray(offset, offset + chunk))
      }
    }
    const sendText = (text: string) => sendBytes(encoder.encode(text))
    function sendSize() {
      if (socket?.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({ type: 'resize', cols: terminal.cols, rows: terminal.rows }))
      }
    }
    terminal.onData((text) => {
      const key = pending.current
      if (key) {
        pending.current = null
        resetModifier()
      }
      if (key === 'Ctrl' && text.length === 1 && /^[a-zA-Z@\[\\\]\^_ ]$/.test(text)) {
        sendText(String.fromCharCode(text.toUpperCase().charCodeAt(0) & 31))
      } else sendText(key === 'Alt' ? `\x1b${text}` : text)
    })
    terminal.onBinary((input) => sendBytes(Uint8Array.from(input, (char) => char.charCodeAt(0))))
    terminal.onResize(sendSize)
    terminal.attachCustomKeyEventHandler((event) => {
      if (event.ctrlKey && event.shiftKey && event.key.toLowerCase() === 't') return false
      if (event.ctrlKey && event.shiftKey && event.key.toLowerCase() === 'c' && terminal.hasSelection()) {
        if (event.type === 'keydown') {
          if (!navigator.clipboard) notify('剪贴板不可用')
          else void navigator.clipboard.writeText(terminal.getSelection()).catch(() => notify('剪贴板不可用'))
        }
        return false
      }
      return true
    })
    inputs.set(id, {
      send: (input) => {
        sendText(input)
        terminal.focus()
      },
      focus: () => terminal.focus(),
    })
    async function start() {
      try {
        const ws = await connect(path, signal)
        socket = ws
        ws.onopen = () => {
          if (signal.aborted) return
          changeTab(id, { status: 'open' })
          sendSize()
          if (active.current && !document.querySelector('dialog[open]')) terminal.focus()
        }
        // The WebSocket opens before SSH authentication. Only PTY output confirms a live session.
        let firstOutput = true
        ws.onmessage = (event) => {
          if (signal.aborted) return
          if (typeof event.data === 'string') setError(event.data)
          else {
            if (firstOutput && path.startsWith('ssh/')) rememberSsh(hostId)
            firstOutput = false
            terminal.write(new Uint8Array(event.data))
          }
        }
        ws.onerror = () => {
          if (!signal.aborted) setError('终端连接失败，请检查主机与网络')
        }
        ws.onclose = (event) => {
          if (signal.aborted) return
          changeTab(id, { status: 'closed' })
          setError((previous) => previous || event.reason || '会话已断开')
        }
      } catch (failure) {
        if (!signal.aborted) {
          changeTab(id, { status: 'closed' })
          setError(message(failure))
        }
      }
    }
    void start()
    return () => {
      controller.abort()
      observer.disconnect()
      inputs.delete(id)
      runtime.current = null
      terminal.dispose()
    }
  }, [id, path, attempt, hostId])
  useEffect(() => {
    const session = runtime.current
    if (!session || !visible) return
    session.terminal.options.fontSize = fontSize || 14
    session.fit.fit()
    if (!document.querySelector('dialog[open]')) session.terminal.focus()
    // 只为当前会话持有图形上下文，切换时释放，驱动不可用时沿用标准渲染。
    let disposed = false
    let release: (() => void) | undefined
    if (window.WebGL2RenderingContext) {
      void import('@xterm/addon-webgl')
        .then(({ WebglAddon }) => {
          if (disposed) return
          const addon = new WebglAddon()
          addon.onContextLoss(() => addon.dispose())
          session.terminal.loadAddon(addon)
          release = () => addon.dispose()
        })
        .catch(() => undefined)
    }
    return () => {
      disposed = true
      release?.()
    }
  }, [visible, fontSize, attempt])
  return (
    <div hidden={!visible} className="pty-pane">
      <div className="pty-host" ref={ref} />
      {(error || tab.status === 'connecting') && (
        <div className="pty-info" role="status">
          <span>{error || '正在连接终端…'}</span>
          {tab.status === 'closed' && (
            <Button onClick={() => changeTab(id, { attempt: attempt + 1, status: 'connecting' })}>重新连接</Button>
          )}
        </div>
      )}
    </div>
  )
}
