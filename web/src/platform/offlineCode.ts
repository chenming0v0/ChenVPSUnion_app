import { currentOrigin, request, send } from '../api/client'
import { android, nativeWrite, offline, type OfflineCodesResult } from './native'

const WINDOW_SECONDS = 900

function storageKey(email: string) {
  return `cvu.offlineSeed:${currentOrigin()}:${email.trim().toLowerCase()}`
}

function lastEmailKey() {
  return `cvu.offlineSeedLast:${currentOrigin()}`
}

function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i)
  return out
}

export function formatOfflineCode(digits: string) {
  const clean = digits.replace(/\D/g, '')
  if (clean.length !== 10) return digits
  return `${clean.slice(0, 4)} ${clean.slice(4, 7)} ${clean.slice(7)}`
}

async function computeWebCode(seed: Uint8Array, win: number, slot: number): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    seed.buffer.slice(seed.byteOffset, seed.byteOffset + seed.byteLength) as ArrayBuffer,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const msg = new TextEncoder().encode(`cvu-offline-v1:${win}:${slot}`)
  const sum = new Uint8Array(await crypto.subtle.sign('HMAC', key, msg))
  const offset = sum[31] & 0x0f
  const value =
    (BigInt(sum[offset] & 0x7f) << 32n) |
    (BigInt(sum[offset + 1]) << 24n) |
    (BigInt(sum[offset + 2]) << 16n) |
    (BigInt(sum[offset + 3]) << 8n) |
    BigInt(sum[offset + 4])
  return String(value % 10000000000n).padStart(10, '0')
}

export async function saveLocalOfflineSeed(email: string, seedBase64: string) {
  const norm = email.trim().toLowerCase()
  if (!norm || !seedBase64) return
  if (android) {
    await nativeWrite(() => offline.saveOfflineSeed({ email: norm, seedBase64 }))
    return
  }
  try {
    localStorage.setItem(storageKey(norm), seedBase64)
    localStorage.setItem(lastEmailKey(), norm)
  } catch {
    /* ignore storage errors */
  }
}

export async function syncOfflineSeed(email: string): Promise<void> {
  try {
    const res = await request<{ seedBase64: string }>('/auth/offline-code/seed')
    if (res?.seedBase64) await saveLocalOfflineSeed(email, res.seedBase64)
  } catch {
    /* silent background sync */
  }
}

export async function rotateOfflineSeed(email: string): Promise<void> {
  const res = await send<{ seedBase64: string }>('/auth/offline-code/rotate', {}, 'POST')
  if (res?.seedBase64) await saveLocalOfflineSeed(email, res.seedBase64)
}

export async function computeOfflineCodes(email?: string): Promise<OfflineCodesResult> {
  if (android) {
    return offline.getOfflineCodes({ email })
  }
  const nowSec = Math.floor(Date.now() / 1000)
  const remainingSeconds = WINDOW_SECONDS - (nowSec % WINDOW_SECONDS)
  let norm = (email || '').trim().toLowerCase()
  let seedBase64 = ''
  try {
    if (!norm) norm = localStorage.getItem(lastEmailKey()) || ''
    if (norm) seedBase64 = localStorage.getItem(storageKey(norm)) || ''
  } catch {
    /* ignore storage errors */
  }
  if (!seedBase64) {
    return { available: false, email: norm, remainingSeconds, windowSeconds: WINDOW_SECONDS }
  }
  const seed = b64ToBytes(seedBase64)
  const win = Math.floor(nowSec / WINDOW_SECONDS)
  const [code1, code2] = await Promise.all([computeWebCode(seed, win, 1), computeWebCode(seed, win, 2)])
  return { available: true, email: norm, code1, code2, remainingSeconds, windowSeconds: WINDOW_SECONDS }
}
