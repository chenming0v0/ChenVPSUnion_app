import { useEffect, useRef, useState } from 'react'
import { can } from '../../api/permissions'
import { useMobile } from '../../api/hooks'
import { Empty } from '../../components/Common'
import { IconButton, Icon } from '../../components/md'
import { navigate, useProfile, useServers } from '../../stores/app'
import { closeTab, newDefault, useTerminal, type Tab } from '../../stores/terminal'
import { Pane, inputs, type Modifier } from './Pane'
import { Picker } from './Picker'
import './terminal.css'
import './desktop-terminal.css'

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
    row.current
      ?.querySelector('[aria-selected=true]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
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
  const profile = useProfile()
  const ssh = can(profile.user, 'bash:exec')
  const primary = useServers().find((host) => host.id === profile.settings.defaultServerId)?.name ?? '未设置'
  const [folded, fold] = useState(false)
  const shortcuts = useTerminal((s) => s.shortcuts)
  const { tabs, current, picker, sidebar } = useTerminal()
  const active = tabs.find((tab) => tab.id === current)
  const [modifier, modify] = useState<Modifier>(null)
  useEffect(() => {
    modify(null)
  }, [current, visible, active?.attempt])
  return (
    <div
      hidden={!visible}
      className={`terminal-view ${mobile ? '' : `d-term-workbench ${sidebar ? '' : 'sidebar-collapsed'}`}`}
    >
      {!mobile && (
        <aside className="d-term-sidebar" inert={!sidebar}>
          <div className="d-term-sidebar-inner">
            <div className="d-term-sb-scroll">
              <div className="d-term-sb-section">
                <div className="d-term-sb-sec-bar">
                  <button
                    className="d-term-sb-sec-head"
                    onClick={() => fold(!folded)}
                    aria-expanded={!folded}
                  >
                    <md-icon className="d-term-fold-ico">{folded ? 'chevron_right' : 'expand_more'}</md-icon>
                    <span className="d-term-sb-sec-title">TABS</span>
                    <span className="d-term-sb-count">{tabs.length}</span>
                  </button>
                  <div className="d-term-sb-sec-actions">
                    {ssh && (
                      <button
                        className="d-term-ico-btn sm"
                        aria-label="新建默认终端"
                        onClick={() => newDefault(true)}
                      >
                        <Icon name="add" />
                      </button>
                    )}
                    <button className="d-term-ico-btn sm" aria-label="打开选择器" onClick={showPicker}>
                      <Icon name="more_vert" />
                    </button>
                  </div>
                </div>
                {!folded && (
                  <div className="d-term-sb-list" role="tablist" aria-label="终端标签">
                    {tabs.map((tab) => (
                      <div
                        className={`d-term-tab-row ${tab.id === current ? 'active' : ''}`}
                        key={tab.id}
                        title={tab.subtitle}
                        onMouseDown={(e) => {
                          if (e.button === 1) e.preventDefault()
                        }}
                        onAuxClick={(e) => {
                          if (e.button === 1) {
                            e.preventDefault()
                            closeTab(tab.id)
                          }
                        }}
                      >
                        <span className="d-term-tab-ico">
                          <Icon name={tab.path.startsWith('ssh/') ? 'dns' : 'deployed_code'} />
                        </span>
                        <button
                          role="tab"
                          aria-selected={tab.id === current}
                          className="d-term-tab-name"
                          onClick={() => useTerminal.setState({ current: tab.id })}
                          onKeyDown={(e) => {
                            if (e.key === 'Delete') closeTab(tab.id)
                            if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
                              e.preventDefault()
                              const next =
                                (tabs.indexOf(tab) +
                                  (['ArrowRight', 'ArrowDown'].includes(e.key) ? 1 : -1) +
                                  tabs.length) %
                                tabs.length
                              useTerminal.setState({ current: tabs[next].id })
                              e.currentTarget
                                .closest('[role=tablist]')
                                ?.querySelectorAll<HTMLElement>('[role=tab]')
                                [next].focus()
                            }
                          }}
                        >
                          {tab.title}
                        </button>
                        <span className="d-term-tab-tag">
                          {tab.path.startsWith('ssh/') ? 'ssh' : 'docker'}
                        </span>
                        <button
                          className="d-term-tab-x"
                          aria-label={`关闭 ${tab.title}`}
                          onClick={() => closeTab(tab.id)}
                        >
                          <Icon name="close" />
                        </button>
                      </div>
                    ))}
                    {!tabs.length && (
                      <button
                        className="d-term-sb-empty-btn"
                        onClick={() => (ssh ? newDefault(true) : showPicker())}
                      >
                        <Icon name="add" />
                        新建终端 ({primary})
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </aside>
      )}
      <div className="pty-content">
        {!mobile && active && shortcuts && (
          <div className="d-term-snip-strip">
            <span className="d-term-snip-label">快捷命令</span>
            {(active.path.startsWith('ssh/')
              ? ['docker ps -a', 'docker stats --no-stream', 'df -h', 'free -h', 'uptime', 'ls -la']
              : ['ls -la', 'ps aux', 'env', 'df -h', 'cat /etc/os-release', 'pwd']
            ).map((command) => (
              <button
                key={command}
                className="term-key-chip"
                onClick={() => inputs.get(active.id)?.send(`${command}\r`)}
              >
                {command}
              </button>
            ))}
            <button className="term-key-chip" onClick={() => inputs.get(active.id)?.send('\x03')}>
              Ctrl+C
            </button>
          </div>
        )}
        {mobile && tabs.length > 0 && <Tabs />}
        {!tabs.length &&
          (mobile ? (
            <Empty icon="terminal" title="暂无活跃终端窗口" />
          ) : (
            <div className="d-term-canvas is-empty">
              <div className="d-term-empty-box">
                <div className="d-term-empty-ico">
                  <Icon name="terminal" />
                </div>
                <div className="d-term-empty-title">暂无活跃终端会话</div>
                <div className="d-term-empty-sub">
                  点击左侧 <span className="mono">+</span> 直接新开默认部署宿主机（<strong>{primary}</strong>
                  ）终端，或点 <span className="mono">⋮</span> 选择任意 SSH 主机。
                </div>
                <div className="d-term-empty-actions">
                  {ssh && (
                    <button className="d-term-quick-chip primary" onClick={() => newDefault(true)}>
                      <Icon name="add" />
                      新建默认终端 ({primary})
                    </button>
                  )}
                  <button className="d-term-quick-chip" onClick={showPicker}>
                    <Icon name="terminal" />
                    {ssh ? '选择其他 SSH 主机' : '选择容器'}
                  </button>
                  <button className="d-term-quick-chip" onClick={() => navigate('settings')}>
                    <Icon name="settings" />
                    配置默认宿主机
                  </button>
                </div>
              </div>
            </div>
          ))}
        {tabs.map((tab) => (
          <Pane
            key={tab.id}
            tab={tab}
            visible={visible && current === tab.id}
            modifier={modifier}
            resetModifier={() => modify(null)}
          />
        ))}
        {mobile && active?.status === 'open' && (
          <Keys tab={active} key={active.id} modifier={modifier} modify={modify} />
        )}
      </div>
      {visible && picker && <Picker />}
    </div>
  )
}
