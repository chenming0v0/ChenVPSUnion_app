import type { Container, Note, Server } from '../api/types'
import { matchFields, matchSingleTerm, parseQuery, type ParsedQuery } from './search-engine.js'

export interface HighlightSegment {
  text: string
  mark: boolean
}

export function highlightSegments(text: string | undefined, query: string | ParsedQuery): HighlightSegment[] {
  const src = String(text ?? '')
  if (!src) return []
  const parsed = typeof query === 'string' ? parseQuery(query) : query
  if (!parsed || !parsed.terms.length) return [{ text: src, mark: false }]

  const hits = new Set<number>()
  for (const term of parsed.terms) {
    const res = matchSingleTerm(src, term)
    if (res?.indexes?.length) {
      for (const idx of res.indexes) hits.add(idx)
    }
  }
  if (!hits.size) return [{ text: src, mark: false }]

  const chars = Array.from(src)
  const segments: HighlightSegment[] = []
  let current = ''
  let marking = hits.has(0)
  for (let i = 0; i < chars.length; i++) {
    const hit = hits.has(i)
    if (hit !== marking && current) {
      segments.push({ text: current, mark: marking })
      current = ''
      marking = hit
    }
    current += chars[i]
  }
  if (current) segments.push({ text: current, mark: marking })
  return segments
}

export function scoreServer(
  server: Server,
  parsed: ParsedQuery,
  options?: { requireDocker?: boolean; dockerHostIds?: Set<string>; extraText?: string },
): number | null {
  if (options?.requireDocker) {
    const hasDocker =
      options.dockerHostIds?.has(server.id) ||
      (server.containerCount != null && server.containerCount > 0)
    if (!hasDocker) return null
  }
  if (!parsed.terms.length) return 1
  const hit = matchFields(parsed, [
    { text: server.name, weight: 1.5 },
    { text: server.tag, weight: 1.25 },
    { text: server.region, weight: 1.15 },
    { text: server.ip, weight: 1.1 },
    { text: server.provider, weight: 1.0 },
    { text: server.osLabel || server.metrics?.os, weight: 0.9 },
    { text: server.username, weight: 0.85 },
    ...(options?.extraText ? [{ text: options.extraText, weight: 1.05 }] : []),
  ])
  return hit ? hit.score : null
}

export function scoreContainer(
  container: Container,
  server: Server | undefined,
  parsed: ParsedQuery,
): number | null {
  if (!parsed.terms.length) return 1
  const ports = container.ports?.join(' ') ?? ''
  const hit = matchFields(parsed, [
    { text: container.name, weight: 1.45 },
    { text: server?.name, weight: 1.3 },
    { text: container.image, weight: 1.15 },
    { text: ports, weight: 1.0 },
    { text: container.project, weight: 1.0 },
    { text: server?.region, weight: 0.9 },
    { text: container.id, weight: 0.85 },
    { text: container.status, weight: 0.85 },
  ])
  return hit ? hit.score : null
}

export function scoreNote(note: Note, server: Server | undefined, parsed: ParsedQuery): number | null {
  if (!parsed.terms.length) return 1
  const hit = matchFields(parsed, [
    { text: note.title, weight: 1.45 },
    { text: server?.name, weight: 1.2 },
    { text: note.category, weight: 1.1 },
    { text: note.content, weight: 0.95 },
  ])
  return hit ? hit.score : null
}

export interface ClusterSearchResult {
  parsed: ParsedQuery
  servers: Server[]
  containers: { container: Container; server?: Server }[]
  notes: { note: Note; server?: Server }[]
}

export function searchCluster(
  rawQuery: string,
  data: { servers: Server[]; containers: Container[]; notes: Note[] },
): ClusterSearchResult {
  const parsed = parseQuery(rawQuery)
  const serverMap = new Map(data.servers.map((s) => [s.id, s]))
  const dockerHostIds = new Set(data.containers.map((c) => c.serverId))
  for (const s of data.servers) {
    if (s.containerCount && s.containerCount > 0) dockerHostIds.add(s.id)
  }

  const mods = parsed.modules
  const hasMods = mods.length > 0
  const hasSsh = mods.includes('ssh')
  const hasDocker = mods.includes('docker')
  const hasHost = mods.includes('host')
  const hasNote = mods.includes('note')
  const wantServers = !hasMods || hasSsh || hasHost
  const requireDockerOnServer = hasSsh && hasDocker && !hasHost
  const wantContainers = !hasMods || hasDocker
  const wantNotes = !hasMods || hasNote
  const hasActiveSearch = Boolean(parsed.terms.length || hasMods)

  const serverScored = !wantServers
    ? []
    : data.servers
        .map((s) => ({
          s,
          score: scoreServer(s, parsed, { requireDocker: requireDockerOnServer, dockerHostIds }),
        }))
        .filter((x): x is { s: Server; score: number } => x.score !== null)
  if (parsed.terms.length) serverScored.sort((a, b) => b.score - a.score)

  const containerScored =
    !hasActiveSearch || !wantContainers
      ? []
      : data.containers
          .map((c) => {
            const srv = serverMap.get(c.serverId)
            return { container: c, server: srv, score: scoreContainer(c, srv, parsed) }
          })
          .filter((x): x is { container: Container; server: Server | undefined; score: number } => x.score !== null)
  if (parsed.terms.length) containerScored.sort((a, b) => b.score - a.score)

  const noteScored =
    !hasActiveSearch || !wantNotes
      ? []
      : data.notes
          .filter((n) => !n.deletedAt)
          .map((n) => {
            const srv = serverMap.get(n.serverId)
            return { note: n, server: srv, score: scoreNote(n, srv, parsed) }
          })
          .filter((x): x is { note: Note; server: Server | undefined; score: number } => x.score !== null)
  if (parsed.terms.length) noteScored.sort((a, b) => b.score - a.score)

  return {
    parsed,
    servers: serverScored.map((x) => x.s),
    containers: containerScored.map(({ container, server }) => ({ container, server })),
    notes: noteScored.map(({ note, server }) => ({ note, server })),
  }
}

const SSH_CMD_RE = /^ssh\s+(?:-p\s*(\d+)\s+)?(?:([^\s@]+)@)?(\[[^\]]+\]|[^\s]+)(?:\s+-p\s*(\d+))?$/i

export function isExplicitSshCommand(rawQuery: string): boolean {
  const input = rawQuery.trim()
  return /^ssh\s/i.test(input) || /^[^\s@]+@[^\s@]+/.test(input)
}

export function filterTerminalHosts(
  hosts: Server[],
  rawQuery: string,
  dockerHostIds?: Set<string>,
): Server[] {
  const input = rawQuery.trim()
  if (!input) return hosts
  if (/^ssh\s/i.test(input)) {
    const parsed = SSH_CMD_RE.exec(input)
    if (!parsed || (parsed[1] && parsed[4])) return []
    const [, first, user, target, last] = parsed
    const address = target.replace(/^\[|\]$/g, '').toLowerCase()
    const port = first || last
    return hosts.filter(
      (host) =>
        (!port || host.port === Number(port)) &&
        (!user || user === host.username) &&
        [host.ip, host.name].some((value) => value.toLowerCase() === address),
    )
  }
  const parsed = parseQuery(input)
  const requireDocker = parsed.modules.includes('ssh') && parsed.modules.includes('docker')
  const scored = hosts
    .map((host) => ({
      host,
      score: scoreServer(host, parsed, { requireDocker, dockerHostIds }),
    }))
    .filter((x): x is { host: Server; score: number } => x.score !== null)
  if (parsed.terms.length) scored.sort((a, b) => b.score - a.score)
  return scored.map((x) => x.host)
}

export function filterTerminalContainers<T extends { item: Container; host: Server }>(
  entries: T[],
  rawQuery: string,
): T[] {
  const input = rawQuery.trim()
  const parsed = parseQuery(input)
  const isRunning = (c: Container) => c.status === 'running' && !c.restarting
  if (!parsed.terms.length) {
    return [...entries].sort((a, b) => Number(isRunning(b.item)) - Number(isRunning(a.item)))
  }
  const scored = entries
    .map((entry) => ({
      entry,
      score: scoreContainer(entry.item, entry.host, parsed),
    }))
    .filter((x): x is { entry: T; score: number } => x.score !== null)
    .sort((a, b) => b.score - a.score || Number(isRunning(b.entry.item)) - Number(isRunning(a.entry.item)))
  return scored.map((x) => x.entry)
}
