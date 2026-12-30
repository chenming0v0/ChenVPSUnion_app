import { request, send } from '../api/client'
import type { LoginResult } from '../api/types'
import { android, offline } from './native'

function b64urlToBytes(input: string): Uint8Array {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(input.length / 4) * 4, '=')
  const bin = atob(padded)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i)
  return out
}

function bytesToB64url(buffer: ArrayBuffer | Uint8Array): string {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer)
  let bin = ''
  for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i])
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function isPasskeySupported() {
  if (android) return true
  return typeof window !== 'undefined' && typeof window.PublicKeyCredential !== 'undefined' && !!navigator.credentials
}

interface RegisterBegin {
  challenge: string
  rp: { name: string; id: string }
  user: { id: string; name: string; displayName: string }
  pubKeyCredParams: { type: 'public-key'; alg: number }[]
  timeout: number
  excludeCredentials?: { type: 'public-key'; id: string }[]
  authenticatorSelection?: AuthenticatorSelectionCriteria
}

export async function registerPasskey(name: string, email: string, enableTwoFactor = false) {
  const begin = await send<RegisterBegin>('/auth/passkey/register/begin', {})
  if (android) {
    const bio = await offline.registerBiometricKey({ email, challenge: begin.challenge })
    return send('/auth/passkey/register/finish', {
      challenge: begin.challenge,
      name: name.trim() || `${bio.deviceModel}（生物识别）`,
      kind: 'android_biometric',
      credentialId: bio.keyId,
      publicKey: bio.publicKey,
      signature: bio.signature,
      enableTwoFactor,
    })
  }
  if (!isPasskeySupported()) throw new Error('当前浏览器不支持通行密钥（WebAuthn）')
  const cred = (await navigator.credentials.create({
    publicKey: {
      challenge: b64urlToBytes(begin.challenge) as BufferSource,
      rp: begin.rp,
      user: {
        id: b64urlToBytes(begin.user.id) as BufferSource,
        name: begin.user.name,
        displayName: begin.user.displayName,
      },
      pubKeyCredParams: begin.pubKeyCredParams,
      timeout: begin.timeout,
      excludeCredentials: (begin.excludeCredentials || []).map((c) => ({
        type: 'public-key' as const,
        id: b64urlToBytes(c.id) as BufferSource,
      })),
      authenticatorSelection: begin.authenticatorSelection,
    },
  })) as PublicKeyCredential | null
  if (!cred) throw new Error('已取消创建通行密钥')
  const resp = cred.response as AuthenticatorAttestationResponse
  const transports = typeof resp.getTransports === 'function' ? resp.getTransports().join(',') : ''
  return send('/auth/passkey/register/finish', {
    challenge: begin.challenge,
    name: name.trim() || '本机通行密钥',
    kind: 'webauthn',
    credentialId: bytesToB64url(cred.rawId),
    attestationObject: bytesToB64url(resp.attestationObject),
    clientDataJSON: bytesToB64url(resp.clientDataJSON),
    transports,
    enableTwoFactor,
  })
}

interface LoginBegin {
  challenge: string
  rpId: string
  timeout: number
  userVerification?: UserVerificationRequirement
  allowCredentials: { type: 'public-key'; id: string; kind?: string; transports?: AuthenticatorTransport[] }[]
}

export async function authenticatePasskey(opts: {
  email?: string
  challengeToken?: string
  trustDevice?: boolean
  remember?: boolean
}): Promise<LoginResult> {
  const begin = await request<LoginBegin>('/auth/passkey/login/begin', {
    method: 'POST',
    body: {
      ...(opts.email ? { email: opts.email.trim() } : {}),
      ...(opts.challengeToken ? { challengeToken: opts.challengeToken } : {}),
    },
    anonymous: true,
  })

  if (android) {
    const email = (opts.email || '').trim()
    if (!email) throw new Error('请先输入账号邮箱，再使用本机生物指纹登录')
    const bio = await offline.signBiometricChallenge({ email, challenge: begin.challenge })
    return request<LoginResult>('/auth/passkey/login/finish', {
      method: 'POST',
      body: {
        challenge: begin.challenge,
        ...(opts.challengeToken ? { challengeToken: opts.challengeToken } : {}),
        kind: 'android_biometric',
        credentialId: bio.keyId,
        signature: bio.signature,
        remember: opts.remember !== false,
        trustDevice: opts.trustDevice !== false,
        client: 'android',
      },
      anonymous: true,
    })
  }

  if (!isPasskeySupported()) throw new Error('当前浏览器不支持通行密钥（WebAuthn）')
  const allow = (begin.allowCredentials || [])
    .filter((c) => c.kind !== 'android_biometric')
    .map((c) => ({
      type: 'public-key' as const,
      id: b64urlToBytes(c.id) as BufferSource,
      ...(c.transports?.length ? { transports: c.transports } : {}),
    }))
  const assertion = (await navigator.credentials.get({
    publicKey: {
      challenge: b64urlToBytes(begin.challenge) as BufferSource,
      rpId: begin.rpId,
      timeout: begin.timeout,
      userVerification: begin.userVerification || 'preferred',
      ...(allow.length ? { allowCredentials: allow } : {}),
    },
  })) as PublicKeyCredential | null
  if (!assertion) throw new Error('已取消通行密钥验证')
  const resp = assertion.response as AuthenticatorAssertionResponse
  return request<LoginResult>('/auth/passkey/login/finish', {
    method: 'POST',
    body: {
      challenge: begin.challenge,
      ...(opts.challengeToken ? { challengeToken: opts.challengeToken } : {}),
      kind: 'webauthn',
      credentialId: bytesToB64url(assertion.rawId),
      authenticatorData: bytesToB64url(resp.authenticatorData),
      clientDataJSON: bytesToB64url(resp.clientDataJSON),
      signature: bytesToB64url(resp.signature),
      remember: opts.remember !== false,
      trustDevice: opts.trustDevice !== false,
    },
    anonymous: true,
  })
}
