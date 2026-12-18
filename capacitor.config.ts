import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'com.chenlin.chenvpsunion',
  appName: '辰林统一服务器管理',
  webDir: 'web/dist',
  loggingBehavior: 'none',
  server: { androidScheme: 'https', hostname: 'localhost' },
  android: { allowMixedContent: false, webContentsDebuggingEnabled: false },
}
export default config
