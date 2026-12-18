# ChenVPSUnion_app

辰林统一服务器管理（ChenVPSUnion）主代码仓库（Public，开发中暂未发布正式 Release）。

> 开源协议（如 MIT / Apache-2.0）待正式发布前确定。请勿向本仓库提交任何真实服务器凭据、`keystore/` 或 `.env`。

## 规划技术栈

- **后端控制端 (`backend/`)**：Go 1.26（SQLite WAL + AES-256-GCM + Argon2id + WSS + SSH Proxy + `embed.FS`）
- **主机探针 (`agent/`)**：Go 1.26 轻量二进制 `cvu-agent`（`linux/amd64`、`linux/arm64`）
- **统一前端 (`web/`)**：React 19 + TypeScript + Vite + `@material/web` + Zustand + `@xterm/xterm`
- **Android 壳 (`android/`)**：Capacitor 7 + Kotlin 原生插件（`com.chenlin.chenvpsunion`，仅 HTTPS/WSS，离线只读加密备注 + 默认指纹/锁屏验证）
- **反向代理部署 (`deploy/`)**：Nginx（HTTPS / WSS 终结）
- **CI 测试 (`.github/workflows/`)**：GitHub Actions 跑者全量验证（暂不对外发布 Release）

> 当前仓库处于初始化就绪阶段，尚未开始编写业务代码。
