import { defineConfig } from '@playwright/test'
import { resolve } from 'node:path'
import { existsSync } from 'node:fs'

if (process.env.GITHUB_ACTIONS || !existsSync('/.dockerenv') || process.env.CVU_REVIEW_SHOTS !== '1') {
  throw new Error('请通过本地 Docker 验收脚本运行原型对比')
}
if (!process.env.CVU_SETUP_TOKEN || !process.env.VISUAL_DIR || !process.env.VISUAL_RUN || !/^http:\/\/127\.0\.0\.1:\d+$/.test(process.env.BASE_URL ?? '')) throw Error('Requires a disposable local Docker test instance')
export default defineConfig({
  testDir: '.', workers: 1, timeout: 180000, reporter: 'list',
  expect: { timeout: 4500 }, outputDir: resolve(process.env.VISUAL_DIR, 'results'),
  use: { baseURL: process.env.BASE_URL, locale: 'zh-CN', deviceScaleFactor: 1, actionTimeout: 15_000, reducedMotion: 'no-preference' },
})
