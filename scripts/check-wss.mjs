import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { chmod } from 'node:fs/promises'
import { spawn, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { join } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'

const url = process.env.CVU_PUBLIC_URL
const work = process.env.CVU_CHECK_DIR
let cookie = ''
async function api(route, data) {
  const response = await fetch(`${url}/api/v1/${route}`, {
    method: data ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', Cookie: cookie, Origin: url },
    body: data && JSON.stringify(data),
  })
  assert.equal(response.status, 200, route)
  const session = response.headers.get('set-cookie')
  if (session) {
    assert.match(session, /Secure/i)
    cookie = session.split(';')[0]
  }
  return response.json()
}
await api('setup/init', {
  setupToken: process.env.CVU_SETUP_TOKEN, name: '部署验收', email: 'owner@example.org', password: randomBytes(24).toString('hex'),
})
const { ticket } = await api('ws-ticket', {})
const ws = new WebSocket(`${url.replace('https:', 'wss:')}/ws/events?ticket=${ticket}`)
const timeout = setTimeout(() => { throw new Error('WSS 验收超时') }, 60000)
await once(ws, 'open')
const event = once(ws, 'message')
const { server, installCommand } = await api('servers', { name: 'CI Linux', mode: 'agent', ip: 'node.example.org' })
assert.equal(JSON.parse((await event)[0].data).type, 'servers')
assert.equal(server.status, 'pending')
const keyFile = join(work, 'agent.key')
const binary = join(work, 'cvu-agent-linux-amd64')
await chmod(binary, 0o700)
const args = ['-id', server.id, '-server', url, '-key-file', keyFile]
const env = { ...process.env, SSL_CERT_FILE: process.env.NODE_EXTRA_CA_CERTS }
execFileSync(binary, [...args, '-enroll'], { env: { ...env, CVU_ENROLL_TOKEN: installCommand.split("'").at(-2) } })
const child = spawn(binary, args, { env, stdio: 'inherit' })
async function until(status) {
  for (;;) {
    const [host] = await api('servers')
    if (host.status === status) return host
    await pause(500)
  }
}
try {
  const online = await until('online')
  assert.ok(online.metrics.cpuCores > 0 && online.metrics.memTotal > 0)
  assert.ok(online.metrics.disks.length > 0)
  const inv = await api(`docker/${server.id}`)
  assert.ok(inv.containers.length >= 2)
  const container = inv.containers.find(c => c.name.startsWith('cvu-nginx-'))
  assert.ok(container)
  const exec = new WebSocket(`${url.replace('https:', 'wss:')}/ws/docker/${container.id}/exec?serverId=${server.id}&ticket=${(await api('ws-ticket', {})).ticket}`)
  exec.binaryType = 'arraybuffer'
  let output = ''
  const done = new Promise((resolve, reject) => {
    exec.onmessage = ({ data }) => {
      if (typeof data === 'string') return reject(new Error(data))
      output += Buffer.from(data).toString()
      if (output.includes('cvu-live-ok') && output.includes('32 95')) resolve()
    }
    exec.onerror = reject
  })
  await once(exec, 'open')
  exec.send(JSON.stringify({ type: 'resize', cols: 95, rows: 32 }))
  exec.send(Buffer.from("printf 'cvu-%s-ok\\n' live; stty size\n"))
  await done
  exec.close()
} finally {
  child.kill('SIGTERM')
  ws.close()
}
const offline = await until('offline')
assert.ok(offline.sampledAt && !offline.metrics)
clearTimeout(timeout)
console.log('TLS、WSS 事件、真实探针、Docker Exec 与断联通过')
