import { useEffect, useRef, useState } from 'react'
import { can } from '../../api/permissions'
import { useMobile } from '../../api/hooks'
import { Empty } from '../../components/Common'
import { Button, Icon, IconButton } from '../../components/md'
import { useProfile, useServers } from '../../stores/app'
import { closeTab, hasSsh, useTerminal, type Tab } from '../../stores/terminal'
import { Pane, inputs, type Modifier } from './Pane'
import { HostOptions, Picker } from './Picker'
import './terminal.css'

const mainKeys: Record<string, string> = {
  'Ctrl+C': '\x03',
  Esc: '\x1b',
  Tab: '\t',
  '⇧Tab': '\x1b[Z',
  '←': '\x1b[D',
  '↑': '\x1b[A',
  '↓': '\x1b[B',
  '→': '\x1b[C',
  'Ctrl+D': '\x04',
  'Ctrl+L': '\x0c',
  'Ctrl+A': '\x01',
  'Ctrl+E': '\x05',
  'Ctrl+R': '\x12',
  'Ctrl+Z': '\x1a',
  Home: '\x1b[H',
  End: '\x1b[F',
}
const tmuxKeys: Record<string, string> = {
  'Ctrl+B': '\x02',
  '竖分屏 %': '\x02%',
  '横分屏 "': '\x02"',
  '下一窗格 O': '\x02o',
  '关闭窗格 X': '\x02x',
  '新建窗口 C': '\x02c',
  '下一窗口 N': '\x02n',
  '分离 D': '\x02d',
}
const showPicker = () => useTerminal.setState({ picker: true })
function Keys({ tab, modifier, modify }: { tab: Tab; modifier: Modifier; modify: (key: Modifier) => void }) {
  const [tmux, setTmux] = useState(false)
  const [snippets, showSnippets] = useState(false)
  const send = (input: string) => {
    modify(null)
    inputs.get(tab.id)?.send(input)
  }
  const commands = tab.path.startsWith('ssh/')
    ? ['uptime', 'df -h', 'free -h', 'docker ps -a', 'ls -la', 'clear']
    : ['pwd', 'ls -la', 'ps aux', 'df -h', 'clear']
  return (
    <div className="keys" onMouseDown={(event) => event.preventDefault()}>
      <div className={`scroll-row snippets ${snippets ? 'expanded' : ''}`}>
        <span className="subtle small">快捷命令</span>
        {commands.map((command) => (
          <button key={command} type="button" onClick={() => send(`${command}\r`)}>
            {command}
          </button>
        ))}
      </div>
      <div className="scroll-row key-strip">
        <IconButton
          label="快捷命令"
          icon="auto_fix_high"
          aria-pressed={snippets}
          onClick={() => showSnippets(!snippets)}
        />
        <button type="button" onClick={() => setTmux(!tmux)} className="accent">
          {tmux ? 'Main' : 'Tmux'}
        </button>
        {(['Ctrl', 'Alt'] as const).map((key) => (
          <button
            type="button"
            key={key}
            aria-pressed={modifier === key}
            onClick={() => {
              modify(modifier === key ? null : key)
              inputs.get(tab.id)?.focus()
            }}
          >
            {key}
          </button>
        ))}
        {Object.entries(tmux ? tmuxKeys : mainKeys).map(([name, input]) => (
          <button key={name} type="button" onClick={() => send(input)}>
            {name}
          </button>
        ))}
      </div>
    </div>
  )
}
function Tabs() {
  const { current, tabs } = useTerminal()
  const row = useRef<HTMLDivElement>(null)
  useEffect(() => {
    row.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [current])
  return (
    <div className="pty-tabs inline">
      <div className="scroll-row grow" role="tablist" aria-label="终端标签" ref={row}>
        {tabs.map((tab) => (
          <div
            key={tab.id}
            className={`pty-tab inline ${current === tab.id ? 'active' : ''}`}
            onMouseDown={(event) => {
              if (event.button === 1) event.preventDefault()
            }}
            onAuxClick={(event) => {
              if (event.button === 1) {
                event.preventDefault()
                closeTab(tab.id)
              }
            }}
          >
            <button
              role="tab"
              type="button"
              title={tab.subtitle}
              aria-selected={current === tab.id}
              onClick={() => useTerminal.setState({ current: tab.id })}
              onKeyDown={(event) => {
                if (event.key === 'Delete') closeTab(tab.id)
                if (['ArrowLeft', 'ArrowRight'].includes(event.key)) {
                  const index = tabs.indexOf(tab)
                  const next = (index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length
                  useTerminal.setState({ current: tabs[next].id })
                  row.current?.querySelectorAll<HTMLElement>('[role=tab]')[next].focus()
                }
              }}
            >
              <span
                className={`dot ${tab.status === 'open' ? 'online' : tab.status === 'closed' ? 'offline' : 'pending'}`}
              />
              <span className="ellipsis">{tab.title}</span>
            </button>
            <IconButton icon="close" label={`关闭 ${tab.title}`} onClick={() => closeTab(tab.id)} />
          </div>
        ))}
      </div>
      <IconButton icon="add" label="新建终端标签" onClick={showPicker} />
    </div>
  )
}
export default function TerminalView({ visible }: { visible: boolean }) {
  const mobile = useMobile()
  const ssh = can(useProfile().user, 'bash:exec')
  const hosts = useServers().filter(hasSsh)
  const { tabs, current, picker, sidebar } = useTerminal()
  const active = tabs.find((tab) => tab.id === current)
  const [modifier, modify] = useState<Modifier>(null)
  useEffect(() => {
    modify(null)
  }, [current, visible, active?.attempt])
  return (
    <div hidden={!visible} className="terminal-view">
      {!mobile && sidebar && ssh && (
        <aside className="pty-sidebar">
          <div className="spread">
            <h3>SSH 主机</h3>
            <IconButton label="打开选择器" icon="add" onClick={showPicker} />
          </div>
          <HostOptions hosts={hosts} />
        </aside>
      )}
      <div className="pty-content">
        {mobile && (
          <button
            type="button"
            className="mobile-command"
            aria-label="选择服务器或输入 SSH 命令"
            onClick={showPicker}
          >
            <Icon name="terminal" />
            <span className="ellipsis">
              {ssh ? '输入 ssh user@host -p 22 或选主机' : '选择宿主机和运行中的容器'}
            </span>
          </button>
        )}
        {tabs.length ? (
          <Tabs />
        ) : (
          <Empty icon="terminal" title="暂无活跃终端窗口">
            {!mobile && (
              <Button variant="primary" icon="add" onClick={showPicker}>
                新建终端
              </Button>
            )}
          </Empty>
        )}
        {tabs.map((tab) => (
          <Pane
            key={tab.id}
            tab={tab}
            visible={visible && current === tab.id}
            modifier={modifier}
            resetModifier={() => modify(null)}
          />
        ))}
        {active?.status === 'open' && <Keys tab={active} key={active.id} modifier={modifier} modify={modify} />}
      </div>
      {visible && picker && <Picker />}
    </div>
  )
}
