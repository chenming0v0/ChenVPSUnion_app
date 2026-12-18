import { access, cp, mkdir, readdir, unlink, rmdir } from 'node:fs/promises'
import { join } from 'node:path'

const source = 'web/dist'
const target = 'backend/internal/site/dist'
await access(join(source, 'index.html'))
await mkdir(target, { recursive: true })
// 移除上一轮带哈希的静态文件，避免二进制重复包含旧版本。
async function clearGenerated(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const file = join(dir, entry.name)
    if (entry.isDirectory()) {
      await clearGenerated(file)
      await rmdir(file)
    } else if (entry.name !== 'README.txt') {
      await unlink(file)
    }
  }
}
await clearGenerated(target)
await cp(source, target, { recursive: true })
