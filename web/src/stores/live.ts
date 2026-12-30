import { useEffect } from 'react'
import { connect, message } from '../api/client'
import { expireSession, loadServers, notify, refreshAll, updateCache, useApp } from './app'

export function useLiveServers() {
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    let timer: number | undefined
    let wait = 1500
    let active = false
    let dirty = false
    let connected = false
    async function reload() {
      if (active) {
        dirty = true
        return
      }
      active = true
      do {
        dirty = false
        await loadServers()
      } while (dirty && !signal.aborted)
      active = false
    }
    function retry() {
      if (signal.aborted) return
      useApp.setState({ status: 'lost' })
      timer = window.setTimeout(open, wait)
      wait = Math.min(30000, wait * 2)
    }
    async function open() {
      try {
        // 设备会话被远程撤销后，握手失败只返回关闭事件，重连前主动确认身份。
        if (connected && !signal.aborted) await refreshAll(true)
        if (signal.aborted) return
        const socket = await connect('events', signal)
        socket.onopen = () => {
          if (signal.aborted) return
          wait = 1500
          useApp.setState({ status: 'live' })
          connected = true
        }
        socket.onmessage = (event) => {
          if (signal.aborted) return
          const text = typeof event.data === 'string' ? event.data : new TextDecoder().decode(event.data)
          try {
            const { type } = JSON.parse(text)
            if (type === 'servers') void reload()
            if (type === 'permissions') void refreshAll(true).catch((error) => notify(message(error)))
            if (type === 'auth_prompt') useApp.setState((state) => ({ promptRevision: state.promptRevision + 1 }))
            if (type === 'notes') {
              void reload()
              const user = useApp.getState().profile?.user
              if (user) void updateCache(user)
              useApp.setState((state) => ({ revision: state.revision + 1 }))
            }
          } catch {
            return
          }
        }
        socket.onclose = (event) => {
          if (signal.aborted) return
          if (event.code === 1008) expireSession()
          else retry()
        }
      } catch {
        retry()
      }
    }
    function foreground() {
      if (!document.hidden)
        void refreshAll(true).catch((error) => {
          if (!signal.aborted) notify(message(error))
        })
    }
    void open()
    document.addEventListener('visibilitychange', foreground)
    window.addEventListener('online', foreground)
    return () => {
      controller.abort()
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', foreground)
      window.removeEventListener('online', foreground)
    }
  }, [])
}
