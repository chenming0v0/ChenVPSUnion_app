export type Pair = { key: string; value: string }
export type Override = { path?: string; options?: string[]; name: string; enabled: boolean; format: string; baseUrl: string; key: string }
export interface Model {
  id: string
  name?: string
  brand: string
  ctx?: string
  caps: string[]
  enabled: boolean
  type?: string
  inputs?: string[]
  outputs?: string[]
  tools?: string[]
  headers?: Pair[]
  body?: Pair[]
  override?: Override
}
export interface Provider extends Override {
  id: string
  brand: string
  preset?: boolean
  models: Model[]
  available: Model[]
  headers: Pair[]
  cache?: boolean
  balance?: boolean
}
export const formats = [
  ['Anthropic Messages', '/v1/messages'], ['Chat Completions', '/chat/completions'],
  ['Responses', '/responses'], ['Google Interactions', '/interactions'],
  ['Google generateContent', '/models/{model}:streamGenerateContent'],
]
export const formatLabel = (name: string) => `${name} (${formats.find(f => f[0] === name)?.[1]})`
export const efforts = ['关闭', '低', '中', '高', '最高']
export const roles = [
  { icon: 'edit_note', tone: 'is-blue', title: '备忘与凭据整理', badge: '备忘密码本',
    desc: '解析粘贴的 SSH 私钥、Root 密码与 API Key', detail: '用于解析粘贴的 SSH 私钥、Root 密码、面板口令与 API Key。' },
  { icon: 'smart_toy', tone: 'is-purple', title: 'Agent 运维助手', badge: '独立通道 · 后续 Agent 使用',
    desc: '多步运维排障、容器诊断与命令规划', detail: '专供后续 Agent 界面的多步运维排障、容器诊断与命令规划，与备忘整理模型完全隔离。' },
  { icon: 'bolt', tone: 'is-green', title: '标题与摘要生成', badge: '轻量任务',
    desc: '用于生成标题、摘要以及执行其他快速后台任务', detail: '用于备忘标题自动命名、日志摘要等高频低成本任务，可选低延迟小模型。' },
]
export const policies = [
  ['私钥本地脱敏占位', '整理前使用占位符替换私钥，整理后在本地回填'],
  ['备忘凭据默认掩码', '默认隐藏备忘中的敏感字段'],
  ['敏感原文零审计留痕', '审计记录中省略敏感原文'],
]
let nextId = 0
export function newProvider(): Provider {
  return { id: `custom-${++nextId}`, name: '', baseUrl: '', key: '', format: formats[1][0], brand: 'custom',
    enabled: true, headers: [], models: [], available: [] }
}
export function newModel(brand: string, id = '', ctx = '', caps: string[] = []): Model {
  return { id, ctx, brand, caps, enabled: true }
}
const full = ['vision', 'tools', 'reasoning']
const flash = newModel('deepseek', 'deepseek-v4.1-flash', '1M', full)
const mini = newModel('openai', 'gpt-5.4-mini', '1M', ['vision', 'tools'])
const gemini = newModel('gemini', 'gemini-2.5-flash', '1M', full)
// 本地预设目录只提供可编辑的配置模板，启用状态不表示已连接服务。
function preset(brand: string, name: string, baseUrl: string, format: number, available: Model[], count: number): Provider {
  return { ...newProvider(), id: brand, brand, name, baseUrl, format: formats[format][0], preset: true,
    enabled: count > 0, available, models: available.slice(0, count) }
}
export function defaults() {
  const providers = [
    preset('deepseek', 'DeepSeek', 'https://api.deepseek.com/v1', 1, [newModel('deepseek', 'deepseek-chat', '128K', ['tools']), newModel('deepseek', 'deepseek-reasoner', '128K', ['reasoning']), flash], 2),
    preset('local', '本地小模型 (Ollama)', 'http://127.0.0.1:11434/v1', 1, [newModel('local', 'qwen2.5:7b-instruct', '32K', ['tools']), newModel('local', 'qwen2.5:3b-instruct', '32K'), newModel('deepseek', 'deepseek-r1:8b', '64K', ['reasoning'])], 2),
    preset('openai', 'OpenAI', 'https://api.openai.com/v1', 2, [mini, newModel('openai', 'gpt-5.4', '1M', full)], 0),
    preset('gemini', 'Gemini', 'https://generativelanguage.googleapis.com/v1beta', 4, [gemini, newModel('gemini', 'gemini-2.5-pro', '1M', full)], 0),
    { ...preset('gateway', 'magpie 网关', 'http://127.0.0.1:3425', 0, [newModel('anthropic', 'claude-opus-4.6', '512K', full), flash, mini, { ...gemini, enabled: false }, newModel('anthropic', 'claude-sonnet-4.6', '512K', full), newModel('local', 'glm-5.3-flash', '1M', ['vision'])], 4), preset: false, cache: true, balance: true },
  ]
  const routes = [1, 4, 0].map((i, index) => ({ provider: providers[i].id, model: providers[i].models[0].id, effort: [1, 3, 0][index] }))
  return { providers, routes, privacy: policies.map(() => true) }
}
