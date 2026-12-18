import { request, RequestError, sessionGeneration } from '../api/client'
import { can, scopeKey } from '../api/permissions'
import type { Host, Note, User } from '../api/types'
import { android, nativeWrite, offline } from './native'

let lastScope = ''
let queue = Promise.resolve()
let cacheEpoch = 0

export function clearCache() {
  cacheEpoch++
  lastScope = ''
  return nativeWrite(() => offline.clear({ logout: false }))
}

export function syncNotes(user: User) {
  if (!android) return Promise.resolve()
  const expected = sessionGeneration()
  const epoch = cacheEpoch
  const current = () => expected === sessionGeneration() && epoch === cacheEpoch
  const next = queue.then(async () => {
    if (!current()) return
    if (!can(user, 'notes:read')) {
      await clearCache()
      return
    }
    const state = await offline.status()
    const directory = await request<Host[]>('/servers/directory')
    const scope = JSON.stringify([scopeKey(user), directory.map((host) => host.id).sort()])
    let full = !state.cursor || scope !== lastScope || state.email !== user.email
    if (!current()) return
    const read = (cursor: number) => request<{ items: Note[]; cursor: number }>(`/notes/snapshot?since=${cursor}`)
    let snapshot
    try {
      snapshot = await read(full ? 0 : state.cursor)
    } catch (error) {
      if (full || !(error instanceof RequestError) || error.status !== 409 || !current()) throw error
      full = true
      snapshot = await read(0)
    }
    if (!current()) return
    await nativeWrite(() => offline.apply({ ...snapshot, directory, full }))
    if (current()) lastScope = scope
  })
  queue = next.catch(() => undefined)
  return next
}
