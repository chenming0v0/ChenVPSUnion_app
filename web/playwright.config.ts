import { defineConfig } from '@playwright/test'

const baseURL = process.env.BASE_URL
if (!baseURL || !process.env.CVU_SETUP_TOKEN) {
  throw new Error('请设置测试控制端 BASE_URL 及测试专用 CVU_SETUP_TOKEN')
}

export default defineConfig({
  testDir: './e2e',
  outputDir: './test-results',
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: 'list',
  use: {
    baseURL,
    browserName: 'chromium',
    viewport: { width: 1092, height: 938 },
    locale: 'zh-CN',
    reducedMotion: 'reduce',
    trace: 'off',
    video: 'off',
    screenshot: 'off',
  },
})
