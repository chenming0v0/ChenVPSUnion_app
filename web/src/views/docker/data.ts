import { useEffect, useMemo, useState } from 'react'
import { message, request, segment, send } from '../../api/client'
import type { Container, DockerInfo, Server } from '../../api/types'
import { bytes } from '../../components/format'
import { useRevision } from '../../stores/app'

export const modules = {
  containers: '容器',
  images: '镜像',
  networks: '网络',
  volumes: '存储卷',
  registries: '仓库',
  settings: '设置',
}
export type Module = keyof typeof modules
export type ResourceKind = 'images' | 'networks' | 'volumes'
export const operations = {
  start: '启动',
  stop: '停止',
  restart: '重启',
  kill: '强制停止',
  pause: '暂停',
  unpause: '恢复',
  remove: '删除',
}
export type Operation = keyof typeof operations
export const states = {
  running: { label: '运行中', tone: 'ok', actions: ['restart', 'pause', 'stop'] },
  paused: { label: '已暂停', tone: 'warn', actions: ['unpause'] },
  stopped: { label: '已停止', tone: 'neutral', actions: ['start', 'remove'] },
  exited: { label: '异常退出', tone: 'err', actions: ['start', 'remove'] },
} satisfies Record<Container['status'], { label: string; tone: string; actions: Operation[] }>

// 多台主机的清单分别上报，合并后按资源标识稳定排序。
export function resourceOrder<T extends { id: string }>(items: T[], hostMode: boolean) {
  return hostMode ? items : items.sort((a, b) => a.id.localeCompare(b.id))
}

export function resourceSize(value: number | undefined, image: boolean) {
  return bytes(value, image ? 2 : 1).replace('iB', 'B').replace(' ', '')
}

export function runAction(
  serverId: string,
  kind: ResourceKind | 'containers',
  id: string,
  action: Operation | 'pull',
  registryId?: string,
) {
  return send(`/docker/${segment(serverId)}/action`, { kind, id, action, registryId })
}
export const identity = (item: { serverId: string; id: string }) => JSON.stringify([item.serverId, item.id])
export interface HostDocker {
  serverId: string
  data?: DockerInfo
  error?: string
}

export function useDocker(hosts: Server[], enabled: boolean) {
  const revision = useRevision()
  const [items, setItems] = useState<HostDocker[]>([])
  const [loading, setLoading] = useState(false)
  const [trigger, setTrigger] = useState(0)
  // 遥测刷新会替换主机对象，按在线主机 ID 集合决定是否重新读取 Docker。
  const ids = JSON.stringify(
    enabled
      ? hosts
          .filter((host) => host.status === 'online')
          .map((host) => host.id)
          .sort()
      : [],
  )
  const online = useMemo<string[]>(() => JSON.parse(ids), [ids])
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    setLoading(online.length > 0)
    setItems((previous) => previous.filter((item) => online.includes(item.serverId)))
    let index = 0
    async function worker() {
      while (index < online.length && !signal.aborted) {
        const serverId = online[index++]
        const item: HostDocker = { serverId }
        try {
          const data = await request<DockerInfo>(`/docker/${segment(serverId)}`, { signal })
          item.data = {
            ...data,
            containers: data.containers ?? [],
            images: data.images ?? [],
            volumes: data.volumes ?? [],
            networks: data.networks ?? [],
          }
        } catch (error) {
          item.error = message(error)
        }
        if (!signal.aborted)
          setItems((previous) => [...previous.filter((entry) => entry.serverId !== serverId), item])
      }
    }
    void Promise.all(Array.from({ length: Math.min(4, online.length) }, worker)).then(() => {
      if (!signal.aborted) setLoading(false)
    })
    return () => controller.abort()
  }, [online, revision, trigger])
  const records = online
    .map((id) => items.find((item) => item.serverId === id))
    .filter((item): item is HostDocker => Boolean(item))
  return { records, loading, reload: () => setTrigger((value) => value + 1) }
}
