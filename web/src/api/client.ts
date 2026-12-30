import { android, nativeWrite, offline, serverOrigin } from '../platform/native'
import type { LoginResult, Profile } from './types'

export class RequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code = '',
    readonly data?: Record<string, unknown>,
  ) {
    super(message)
  }
}

export const message = (error: unknown) => (error instanceof Error ? error.message : '请求失败，请重试')
export const segment = encodeURIComponent
export const query = (values: Record<string, string>) => new URLSearchParams(values).toString()

let origin = location.origin
export const currentOrigin = () => origin
let access = ''
let generation = 0
let renewing: Promise<Profile> | undefined
let onExpired = () => {}
let onRenewed: (profile: Profile) => void = () => {}
let onDenied: () => Promise<void> = async () => {}

export function bindAuth(expired: () => void, renewed: (profile: Profile) => void, denied: () => Promise<void>) {
  onExpired = expired
  onRenewed = renewed
  onDenied = denied
}
export function setOrigin(value: string) {
  if (android) origin = serverOrigin(value)
}
export function sessionGeneration() {
  return generation
}
export function forgetSession() {
  generation++
  access = ''
  renewing = undefined
  if (android) return nativeWrite(() => offline.clear({ logout: true }))
  return Promise.resolve()
}

function checkSession(expected: number) {
  if (expected !== generation) throw new DOMException('会话已切换', 'AbortError')
}

export async function acceptSession(result: LoginResult, expected = generation): Promise<Profile> {
  checkSession(expected)
  const { user, settings, siteTitle, accessToken, refreshToken, trustedDeviceToken } = result
  if (android) {
    if (!refreshToken || !accessToken) throw new Error('控制端未签发安卓凭据')
    await nativeWrite(() => offline.saveSession({ email: user.email, refreshToken }))
    if (trustedDeviceToken) {
      await nativeWrite(() => offline.saveTrustedDevice({ email: user.email, token: trustedDeviceToken }))
    }
    checkSession(expected)
    access = accessToken
  }
  return { user, settings, siteTitle }
}

async function refresh(expected: number) {
  const { refreshToken } = await offline.session()
  checkSession(expected)
  if (!refreshToken) throw new RequestError('请重新登录', 401)
  const result = await request<LoginResult>('/auth/refresh', {
    method: 'POST',
    body: { refreshToken },
    anonymous: true,
  })
  return acceptSession(result, expected)
}

export function renewSession() {
  if (!renewing) {
    const expected = generation
    renewing = refresh(expected)
      .then((profile) => {
        checkSession(expected)
        onRenewed(profile)
        return profile
      })
      .finally(() => {
        if (generation === expected) renewing = undefined
      })
  }
  return renewing
}

type Options = {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  signal?: AbortSignal
  body?: unknown
  anonymous?: boolean
  retried?: boolean
}

export async function request<T>(path: string, options: Options = {}): Promise<T> {
  const { method = 'GET', signal, body, anonymous, retried } = options
  const expected = generation
  const token = access
  const headers = new Headers({ Accept: 'application/json' })
  if (method !== 'GET') headers.set('Content-Type', 'application/json')
  if (android && !anonymous && token) headers.set('Authorization', `Bearer ${token}`)
  if (android && (path === '/auth/login' || path === '/auth/passkey/login/finish') && body && typeof body === 'object') {
    const emailVal = String((body as Record<string, unknown>).email || '').trim()
    if (emailVal) {
      try {
        const td = await offline.getTrustedDevice({ email: emailVal })
        if (td?.token) headers.set('X-CVU-Trusted-Device', td.token)
      } catch {
        /* continue without trusted header */
      }
    }
  }
  const controller = new AbortController()
  const cancel = () => controller.abort()
  signal?.throwIfAborted()
  signal?.addEventListener('abort', cancel, { once: true })
  let timeout = 15000
  if (path === '/auth/refresh') timeout = 6000
  if (path.startsWith('/docker/')) timeout = path.endsWith('/action') ? 305000 : 45000
  const timer = window.setTimeout(cancel, timeout)
  let response: Response
  let text: string
  try {
    response = await fetch(`${origin}/api/v1${path}`, {
      method,
      headers,
      signal: controller.signal,
      cache: 'no-store',
      redirect: 'error',
      credentials: android ? 'omit' : 'same-origin',
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    text = await response.text()
  } catch {
    signal?.throwIfAborted()
    throw new RequestError(controller.signal.aborted ? '控制端响应超时' : '无法连接控制端，请检查网络和证书', 0)
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', cancel)
  }
  checkSession(expected)
  if (!anonymous && response.status === 401) {
    if (android && !retried) {
      try {
        // 多个并行请求使用同一轮刷新，避免重复消费轮换凭据。
        if (token === access) await renewSession()
      } catch (error) {
        if (error instanceof RequestError && [401, 403].includes(error.status) && expected === generation)
          onExpired()
        throw error
      }
      checkSession(expected)
      return request<T>(path, { ...options, retried: true })
    }
    onExpired()
  }
  if (!anonymous && response.status === 403) {
    if (path === '/me') onExpired()
    else if (android) await onDenied()
  }
  let data
  try {
    data = text ? JSON.parse(text) : { ok: true }
  } catch {
    throw new RequestError(`控制端响应格式异常（${response.status}）`, response.status)
  }
  if (!response.ok)
    throw new RequestError(
      data?.error || `请求失败（${response.status}）`,
      response.status,
      data?.code,
      data && typeof data === 'object' ? (data as Record<string, unknown>) : undefined,
    )
  return data as T
}

export function send<T = { ok: true }>(
  path: string,
  body: unknown = {},
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE' = 'POST',
) {
  return request<T>(path, { method, body })
}

export async function connect(path: string, signal: AbortSignal) {
  const url = new URL(`/ws/${path}`, origin)
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  if (android) {
    const { ticket } = await request<{ ticket: string }>('/ws-ticket', { method: 'POST', body: {}, signal })
    url.searchParams.set('ticket', ticket)
  }
  signal.throwIfAborted()
  const socket = new WebSocket(url)
  socket.binaryType = 'arraybuffer'
  signal.addEventListener('abort', () => socket.close(), { once: true })
  return socket
}
