export type Role = 'Owner' | 'Admin' | 'Member' | 'Viewer'
export interface User {
  id: string
  name: string
  email: string
  role: Role
  groupId: string
  status: 'active' | 'paused'
  serverIds: string[]
  includeFutureHosts: boolean
  permissions: string[]
  twoFactorEnabled: boolean
  avatar?: string
  phone?: string
  backupEmail?: string
  timezone?: string
  language?: string
  hostCount: number
  automations?: { id: string; name: string; task: string; issued: boolean }[]
}
export interface Group {
  id: string
  name: string
  description?: string
  memberCount?: number
}
export interface Settings {
  defaultServerId: string
  autoOpen: boolean
  fontSize: number
}
export interface Profile {
  user: User
  siteTitle: string
  settings: Settings
}
export interface LoginResult extends Profile {
  accessToken?: string
  refreshToken?: string
  trustedDeviceToken?: string
}
export type TwoFactorMethod = 'prompt' | 'passkey' | 'totp' | 'offline_code' | 'email' | 'backup'
export interface LoginChallenge {
  challengeToken: string
  methods: TwoFactorMethod[]
  defaultMethod: TwoFactorMethod
  promptNumber: number
  promptDevices: string[]
  emailHint: string
  riskLevel: 'low' | 'medium' | 'high'
  riskScore: number
  riskReasons: string[]
  expiresIn: number
}
export interface PendingPrompt {
  id: string
  choices: number[]
  riskLevel: 'low' | 'medium' | 'high'
  riskScore: number
  riskReasons: string[]
  device: string
  ip: string
  createdAt: string
  expiresIn: number
}
export interface PasskeyItem {
  id: string
  name: string
  kind: 'webauthn' | 'android_biometric'
  transports: string
  createdAt: string
  lastUsedAt: string
}
export interface TrustedDeviceItem {
  id: string
  device: string
  ip: string
  createdAt: string
  lastUsedAt: string
  expiresAt: string
  current: boolean
}
export interface SecurityOverview {
  twoFactorEnabled: boolean
  twoFactorSince: string
  skipPasswordEnabled: boolean
  prompt2faEnabled: boolean
  email2faEnabled: boolean
  totpEnabled: boolean
  offlineCodeReady: boolean
  backupCodeCount: number
  promptDeviceCount: number
  smtpReady: boolean
  emailHint: string
  passkeys: PasskeyItem[]
  trustedDevices: TrustedDeviceItem[]
}
export interface MailSettingsConfig {
  enabled: boolean
  host: string
  port: number
  security: 'ssl' | 'starttls' | 'none'
  username: string
  hasPassword?: boolean
  password?: string
  clearPassword?: boolean
  fromName: string
  fromEmail: string
  riskAlertEnabled: boolean
}
export interface Session {
  id: string
  device: string
  ip: string
  createdAt: string
  current: boolean
}
export interface Token {
  id: string
  name: string
  owner: string
  ownerId?: string
  issuerId: string
  lastUsedAt: string | null
  useCount: number
  purpose: string
  task: string
  serverIds: string[]
  scopes: string[]
  expiresAt: string
  status: 'active' | 'paused' | 'revoked' | 'expired'
  createdAt: string
  hostCount: number
}
export interface AccessList<T> {
  items: T[]
  totalHosts: number
}
export interface Host {
  id: string
  name: string
  ip: string
}
export interface Metrics {
  cpu: number
  mem: number
  load: number
  cpuCores: number
  cpuModel: string
  os: string
  kernel: string
  memTotal: number
  uptime: number
  netUp: number
  netDown: number
  disks: { mount: string; total: number; used: number; pct: number }[]
}
export interface Server extends Host {
  mode: 'ssh' | 'agent'
  port: number
  username: string
  region: string
  provider: string
  expireDate: string
  tag?: string
  osLabel?: string
  cpuCores?: number
  cpuModel?: string
  memTotal?: string
  diskTotal?: string
  lat?: number
  lng?: number
  status: 'pending' | 'connecting' | 'online' | 'offline' | 'ssh-only'
  noteCount?: number
  containerCount?: number
  runningCount?: number
  sampledAt?: string
  metrics?: Metrics
}
export interface Note {
  id: string
  serverId: string
  title: string
  content: string
  category: string
  pinned: boolean
  version: number
  updatedAt: string
  deletedAt?: string
}
export interface AuditEntry {
  id: string
  actor: string
  action: string
  target: string
  serverId: string
  ip: string
  createdAt: string
}
export interface Container {
  id: string
  serverId: string
  name: string
  image: string
  status: 'running' | 'paused' | 'stopped' | 'exited'
  project?: string
  startedAt?: string
  finishedAt?: string
  restarting?: boolean
  restartCount?: number
  restartPolicy?: string
  network?: string
  exitCode: number
  ports: string[]
  cpu?: number
  mem?: number
  memLimit?: number
  env: string[]
  mounts: { source: string; destination: string; rw: boolean }[]
  createdAt: string
}
export interface DockerResource {
  id: string
  name: string
  serverId: string
  usedBy: string[]
  system: boolean
  driver?: string
  size?: number
  createdAt?: string
  mountpoint?: string
  subnet?: string
  gateway?: string
}
export interface DockerSettings {
  registryMirrors: string[] | null
  draft: string[]
  dockerVersion: string
  dataRoot: string
}
export interface DockerInfo {
  containers: Container[]
  images: DockerResource[]
  networks: DockerResource[]
  volumes: DockerResource[]
  settings: DockerSettings
}
export interface Registry {
  id: string
  name: string
  url: string
  user: string
  remark: string
}
export interface SearchResults {
  servers: Server[]
  notes: Note[]
  containers: Container[]
}
