import { readdir, readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'

const root = 'web/dist'
const html = await readFile(join(root, 'index.html'), 'utf8')
const assets = await readdir(join(root, 'assets'))
let initial = 0
let total = 0
for (const file of assets.filter(name => name.endsWith('.js'))) {
  const path = join(root, 'assets', file)
  total += (await stat(path)).size
  if (html.includes(file)) initial += gzipSync(await readFile(path)).byteLength
}
console.log(`首屏 JS (gzip) ${Math.ceil(initial / 1024)} KiB，全部 JS ${Math.ceil(total / 1024)} KiB`)
if (initial > 600 * 1024) console.warn('::warning::首屏 JavaScript 超过 600 KiB，请检查地图及终端分包。')
