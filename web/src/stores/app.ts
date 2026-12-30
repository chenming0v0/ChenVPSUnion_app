import { create } from 'zustand'
import {
  acceptSession,
  bindAuth,
  forgetSession,
  message,
  renewSession,
  request,
  RequestError,
  send,
  sessionGeneration,
  setOrigin,
} from '../api/client'
import { can, scopeKey } from '../api/permissions'
import type { LoginResult, Profile, Server, User } from '../api/types'
import { captureMobileTransition } from '../components/mobileProviderMotion'
import { android, nativeWrite, offline, serverOrigin } from '../platform/native'
import { syncOfflineSeed } from '../platform/offlineCode'
import { clearCache, syncNotes } from '../platform/snapshot'

export type Stage = 'loading' | 'configure' | 'offline' | 'error' | 'setup' | 'created' | 'login' | 'ready'
export type Page =
  'servers' | 'docker' | 'terminal' | 'team' | 'tokens' | 'notes' | 'logs' | 'settings' | 'agent' | 'more' | 'models' | 'providers'
export type Target = { providerId?: string; settingsTab?: 'ai' | 'ai-routing' | 'mail' | 'security'; serverId?: string; containerId?: string; noteId?: string }
interface AppState {
  stage: Stage
  profile: Profile | null
  error: string
  accounts: string[]
  email: string
  servers: Server[]
  serverLoading: boolean
  serverError: string
  revision: number
  promptRevision: number
  page: Page
  target: Target
  status: 'connecting' | 'live' | 'lost'
  toast: string
}
const initial: AppState = {
  stage: 'loading',
  profile: null,
  error: '',
  accounts: [],
  email: '',
  servers: [],
  serverLoading: true,
  serverError: '',
  revision: 0,
  promptRevision: 0,
  page: 'servers',
  target: {},
  status: 'connecting',
  toast: '',
}
export const useApp = create<AppState>(() => initial)
const { getState, setState } = useApp
export const useProfile = () => useApp((state) => state.profile!)
export const useServers = () => useApp((state) => state.servers)
export const useRevision = () => useApp((state) => state.revision)
export const navigate = (page: Page, target: Target = {}) => {
  captureMobileTransition(page, target)
  setState({ page, target })
}

let toastTimer: number | undefined
export function notify(text: string) {
  setState({ toast: text })
  clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => setState({ toast: '' }), 3500)
}

function remember(profile: Profile) {
  const email = profile.user.email
  const accounts = [email, ...getState().accounts.filter((item) => item !== email)]
  if (profile.user.permissions == null) profile.user.permissions = []
  if (profile.user.serverIds == null) profile.user.serverIds = []
  return { profile, accounts, email }
}

function enter(profile: Profile) {
  setState({ ...remember(profile), stage: 'ready', error: '', serverLoading: true })
  void loadServers()
  void updateCache(profile.user)
  void syncOfflineSeed(profile.user.email)
}
export async function updateCache(user: User) {
  try {
    await syncNotes(user)
  } catch (error) {
    if (getState().profile?.user.id === user.id) notify(`离线备忘刷新失败，${message(error)}`)
  }
}

export async function authenticate(
  path: '/auth/login' | '/setup/init',
  fields: Record<string, string | boolean>,
) {
  const expected = sessionGeneration()
  const body = android ? { ...fields, client: 'android' } : fields
  const result = await request<LoginResult>(path, { method: 'POST', body, anonymous: true })
  const profile = await acceptSession(result, expected)
  if (path === '/setup/init') setState({ ...remember(profile), stage: 'created' })
  else enter(profile)
}

export async function completeLogin(result: LoginResult, expected = sessionGeneration()) {
  const profile = await acceptSession(result, expected)
  enter(profile)
}

export function finishSetup(later: boolean) {
  const { profile } = getState()
  if (!profile) return
  enter(profile)
  if (!later) navigate('settings')
}
export async function boot() {
  setState({ stage: 'loading', error: '' })
  let cached = false
  try {
    if (android) {
      const status = await offline.status()
      const serverUrl = status.serverUrl || 'https://vps.clya.top'
      if (!status.serverUrl) await nativeWrite(() => offline.configure({ serverUrl }))
      setOrigin(serverUrl)
      cached = !!status.email
      if (cached) {
        enter(await renewSession())
        return
      }
    }
    const { initialized } = await request<{ initialized: boolean }>('/setup/status', { anonymous: true })
    if (!initialized) setState({ stage: 'setup' })
    else if (android) setState({ stage: 'login' })
    else enter(await request<Profile>('/me', { anonymous: true }))
  } catch (failure) {
    if (failure instanceof RequestError && [401, 403].includes(failure.status)) {
      await reset('')
    } else {
      const disconnected = cached && failure instanceof RequestError && failure.status === 0
      setState({ stage: disconnected ? 'offline' : 'error', error: message(failure) })
    }
  }
}

async function reset(email: string) {
  const accounts = getState().accounts
  setState({ ...initial, accounts, email })
  try {
    await forgetSession()
    setState({ stage: 'login' })
  } catch (failure) {
    setState({ stage: 'error', error: message(failure) })
  }
}
let switchTarget = ''
export async function logout(nextEmail = '') {
  switchTarget = nextEmail
  try {
    await send('/auth/logout')
  } catch (error) {
    if (!android && getState().profile) throw error
  } finally {
    switchTarget = ''
  }
  if (getState().profile) await reset(nextEmail)
}
export async function configure(value: string) {
  const serverUrl = serverOrigin(value)
  const status = await offline.status()
  if (status.serverUrl !== serverUrl) {
    if (getState().profile) await logout()
    else await forgetSession()
    try {
      await nativeWrite(() => offline.configure({ serverUrl }))
    } catch (error) {
      setState({ ...initial, stage: 'error', error: message(error) })
      return
    }
    setState({ ...initial })
  }
  await boot()
}

let sequence = 0
export async function loadServers() {
  const id = ++sequence
  const profile = getState().profile
  if (!profile) return
  if (!can(profile.user, 'server:read')) {
    setState({ servers: [], serverLoading: false, serverError: '' })
    return
  }
  try {
    const servers = await request<Server[]>('/servers')
    if (id !== sequence) return
    const previous = getState()
    const changed =
      !previous.serverLoading &&
      (servers.length !== previous.servers.length ||
        servers.some((item, index) => previous.servers[index].id !== item.id))
    setState({ servers, serverError: '', serverLoading: false })
    if (changed) {
      if (previous.page === 'team' || previous.page === 'tokens')
        setState((state) => ({ revision: state.revision + 1 }))
      void updateCache(profile.user)
    }
  } catch (error) {
    if (id === sequence && getState().profile)
      setState({ servers: [], serverError: message(error), serverLoading: false })
  }
}
export function replaceProfile(profile: Profile) {
  const previous = getState().profile
  if (!previous) return
  if (scopeKey(previous.user) !== scopeKey(profile.user)) {
    if (android) void clearCache().catch((error) => notify(message(error)))
    setState({ servers: [], serverLoading: true, page: 'servers', target: {} })
  }
  setState(remember(profile))
}
export async function refreshAll(silent = false) {
  const profile = await request<Profile>('/me')
  replaceProfile(profile)
  await Promise.all([loadServers(), updateCache(profile.user)])
  setState((state) => ({ revision: state.revision + 1 }))
  if (!silent) notify(getState().serverError || '已刷新')
}
export function expireSession() {
  if (getState().stage === 'ready') void reset(switchTarget)
}

bindAuth(
  expireSession,
  (profile) => {
    const previous = getState().profile
    if (!previous) return
    const scopeChanged = scopeKey(previous.user) !== scopeKey(profile.user)
    replaceProfile(profile)
    if (scopeChanged) {
      void loadServers()
      void updateCache(profile.user)
    }
  },
  clearCache,
)
