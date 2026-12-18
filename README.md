# ChenVPSUnion_app

辰林统一服务器管理（ChenVPSUnion）主代码子仓库（Private）。

- 上级超仓库：`https://github.com/chenming0v0/ChenVPSUnion`
- 原型参考子仓库：`https://github.com/chenming0v0/ChenVPSUnion_html`

## 规划技术栈

- **后端控制端 (`backend/`)**：Go 1.26（SQLite WAL + AES-256-GCM + Argon2id + WSS + SSH Proxy + `embed.FS`）
- **主机探针 (`agent/`)**：Go 1.26 轻量二进制 `cvu-agent`（`linux/amd64`、`linux/arm64`）
- **统一前端 (`web/`)**：React 19 + TypeScript + Vite + `@material/web` + Zustand + `@xterm/xterm`
- **Android 壳 (`android/`)**：Capacitor 7 + Kotlin 原生插件（`com.chenlin.chenvpsunion`，仅 HTTPS/WSS，离线只读加密备注 + 默认指纹/锁屏验证）
- **反向代理部署 (`deploy/`)**：Nginx（HTTPS / WSS 终结）
- **CI 测试 (`.github/workflows/`)**：GitHub Actions 跑者全量验证（暂不对外发布 Release）

> 当前仓库处于初始化就绪阶段，尚未开始编写业务代码。
