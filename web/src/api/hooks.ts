import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { message, request } from './client'

const narrow = matchMedia('(max-width: 1023px)')
function listen(listener: () => void) {
  narrow.addEventListener('change', listener)
  return () => narrow.removeEventListener('change', listener)
}
export const useMobile = () => useSyncExternalStore(listen, () => narrow.matches)

export function useRemote<T>(path: string | null, revision = 0) {
  const [state, set] = useState<{ path: string | null; data?: T; error?: string; loading: boolean }>({
    path,
    loading: !!path,
  })
  const [retry, setRetry] = useState(0)
  const reload = useCallback(() => setRetry((value) => value + 1), [])
  useEffect(() => {
    if (!path) return
    const controller = new AbortController()
    set((prev) => ({ path, data: prev.path === path ? prev.data : undefined, loading: true }))
    request<T>(path, { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) set({ path, data, loading: false })
      })
      .catch((error) => {
        if (!controller.signal.aborted) set({ path, error: message(error), loading: false })
      })
    return () => controller.abort()
  }, [path, revision, retry])
  const current = path && state.path === path ? state : { data: undefined, loading: !!path, error: undefined }
  return { ...current, reload }
}

export function useAction() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pending = useRef(false)
  async function run(action: () => Promise<void>) {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (failure) {
      setError(message(failure))
    } finally {
      pending.current = false
      setBusy(false)
    }
  }
  return { run, busy, error, setError }
}
