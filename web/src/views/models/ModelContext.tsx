import { createContext, useContext, useState, type ReactNode } from 'react'
import { defaults, type Provider } from './catalog'
import './providers.css'
import './routing.css'
import './mobile-providers.css'
import './mobile-routing.css'
import './editor.css'
import './layout.css'

// 配置跟随当前账号的 Shell 卸载，密钥与请求参数不写入持久化存储。
function useConfiguration() {
  const [config, set] = useState(defaults)
  const [selected, select] = useState('gateway')
  const [adding, add] = useState(false)
  function save(provider: Provider) {
    set(prev => ({ ...prev, providers: prev.providers.some(p => p.id === provider.id)
      ? prev.providers.map(p => p.id === provider.id ? provider : p) : [...prev.providers, provider] }))
  }
  function remove(id: string) {
    set(prev => ({ ...prev, providers: prev.providers.filter(p => p.id !== id) }))
    select('')
  }
  function assign(index: number, values: Partial<typeof config.routes[number]>) {
    set(prev => ({ ...prev, routes: prev.routes.map((r, i) => i === index ? { ...r, ...values } : r) }))
  }
  function toggle(index: number) {
    set(prev => ({ ...prev, privacy: prev.privacy.map((on, i) => i === index ? !on : on) }))
  }
  return { ...config, selected, select, save, remove, assign, toggle, adding, add }
}
const Configuration = createContext<ReturnType<typeof useConfiguration> | null>(null)
export function ModelContext({ children }: { children: ReactNode }) {
  return <Configuration.Provider value={useConfiguration()}>{children}</Configuration.Provider>
}
export const useModels = () => useContext(Configuration)!
