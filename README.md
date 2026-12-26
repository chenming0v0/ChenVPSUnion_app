# 辰林统一服务器管理 · ChenVPSUnion

Go 控制端将 React 网页打进同一个二进制。电脑和手机浏览器共用 HTTPS 站点，安卓应用用 Capacitor 加载本地页面，联网访问同一 API，离线可验证身份后查看加密备忘。Linux 探针通过出站 WSS 上传资源采样并连接本机 Docker Engine。纯 SSH 主机可以直接打开终端。

## 用 Docker Compose 启动

准备 Docker Compose、宿主机 Nginx 和站点域名的有效证书。在仓库根目录执行以下命令，把 `panel.example.org` 换成实际域名。

```sh
export CVU_PUBLIC_URL=https://panel.example.org
docker compose -f deploy/docker-compose.yml up -d --build
docker compose -f deploy/docker-compose.yml logs controller
```

1. 将 `deploy/nginx/chenvpsunion.conf.example` 放入 Nginx 的 `http` 配置目录，替换域名与两条证书路径。用 `nginx -t` 检查后重载 Nginx。Compose 将控制端端口绑定到宿主机 `127.0.0.1:8080`，只信任模板中网桥网关转发的客户端 IP。自定义网段时同步调整 `TRUSTED_PROXIES`。
2. 访问站点，在向导中输入启动日志中的一次性 Setup Token、所有者昵称、邮箱和至少 12 个字符的密码。第二步可以填写站点标题。建号成功后初始化入口锁定，默认工作组为「辰林核心运维组」。
3. 在系统设置里启用两步验证，扫描验证器二维码并保存一次性备用码。通过「接入主机」选择纯 SSH 或安装探针。需要交互终端时，从可信渠道核对目标机公钥指纹，例如在目标机上执行 `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub -E sha256`。
4. 选择探针后，在目标 Linux 机器执行页面生成的安装命令。脚本校验 SHA-256，安装 `/usr/local/bin/cvu-agent` 和 systemd 服务，将探针密钥写入 `/var/lib/cvu-agent/agent.key`。注册令牌只能使用一次。授权 Docker 管理和终端操作的成员可以操作对应主机，分配时请核对具体主机和动作。在 Linux 上可用 `systemctl status cvu-agent` 和 `journalctl -u cvu-agent` 查看连接情况。

## 配置与恢复

| 环境变量 | 作用 |
| --- | --- |
| `CVU_PUBLIC_URL` | 外部 HTTPS 根地址，含非标准端口，决定浏览器来源校验和安装命令中的地址 |
| `CVU_LISTEN` | 裸机默认 `127.0.0.1:8080`，镜像内部 `0.0.0.0:8080` |
| `TRUSTED_PROXIES` | 逗号分隔的代理 IP 或 CIDR。单机 Nginx 代理裸机服务时可设为 `127.0.0.1/32` |
| `CVU_DATA_DIR` | SQLite 和本地主密钥所在目录，裸机默认 `data`，容器挂载到 `/opt/cvu/data` |
| `CVU_MASTER_KEY` | 可选，标准 Base64 编码的 32 字节随机密钥。留空时首次运行自动生成权限为 0600 的 `master.key` |
| `CVU_ADMIN_EMAIL`、`CVU_ADMIN_PASSWORD` | 同时设置时只在空库自动建号，首次登录后可从部署环境中移除 |
| `CVU_SETUP_TOKEN` | 自定义初始令牌，至少 16 个字符。留空时每次未初始化启动都会在日志生成新值 |
| `CVU_AGENT_DIR` | 安装脚本、两种架构的探针与 `SHA256SUMS` 所在目录，裸机默认 `bin` |

备份时暂停写入并复制完整数据目录，包含 SQLite 的 WAL 文件。单独保管对应的主密钥。恢复时同时还原数据库和密钥，再启动服务，程序会校验密钥并按顺序执行迁移。Compose 的 `state` 卷在容器重建后继续使用。

## 从源码构建

准备 Go 1.26.4 或更高的 1.26 补丁版本、Node 24、npm。Linux 或 Git Bash 下从仓库根目录运行。

```sh
npm ci --prefix web
npm run typecheck --prefix web
npm run build --prefix web
npm run embed
bash scripts/build-go.sh backend
bash scripts/build-go.sh agent
```

`bin` 目录会包含 Linux amd64 与 arm64 的控制端、探针和安装文件。开发环境可在完成 `embed` 后运行 `cd backend` 和 `go run ./cmd/server`。从 `backend` 目录运行时将 `CVU_AGENT_DIR` 设为 `../bin`。

## 自动化测试与发行

- `01 · 自动化测试` 在分支推送、PR 或手动触发时运行七项检查。仅编译测试所需的程序，浏览器执行交互和布局断言，不保存验收截图。容器与反向代理联调使用跑者的临时环境。
- `02 · 构建发行包` 在推送 `v1.2.3` 这类版本标签时运行。Android 签名包和双架构 Docker 镜像独立构建。两种架构的镜像验证通过后推送 GHCR，随后从同次运行汇总 9 个文件和 `SHA256SUMS`，创建 GitHub Release 草稿。手动选择分支运行时只构建签名 APK。
- 正式发布前人工复核草稿。生产服务器由管理员另行备份和更新，Actions 不连接线上环境。

## 在本地 Docker 编译调试 APK

从应用仓库根目录执行以下 PowerShell 命令。容器内完成 Web 编译、Capacitor 同步、Android 单元测试和调试包编译。首次运行会下载 Linux 构建工具和 Gradle 依赖。

```powershell
docker build -t cvu-android-local -f android/Dockerfile .
docker run --rm -v cvu-review-gradle:/cache -v "${PWD}/android/app/build:/out" cvu-android-local
```

测试包位于 `android/app/build/app-debug.apk`。首次打开默认连接 `https://vps.clya.top`，可在登录页或设置中更换 HTTPS 控制端。离线锁默认开启，设备应先设置系统锁屏。主动退出、切号和鉴权失效会清除本机缓存，网络失败保留已同步数据。

## 验收入口

- `python3 scripts/guardrails.py` 检查已跟踪源码、敏感数据和网络策略。`backend` 和 `agent` 分别执行 `go vet ./...`、`go test -race ./...`。
- CI 在临时 Linux 运行器启动 OpenSSH 和测试容器，使用真实 PTY 测试输入、窗口尺寸和撤销。`scripts/deploy-check.sh` 在独立运行器测试 Compose、Nginx、TLS、WSS、探针和容器 Exec，使用端口 8080、18080 和 18443。
- 浏览器测试需要一个独立空库，设置 `CVU_SETUP_TOKEN` 和 `BASE_URL`，在 `web` 下运行 `npx playwright install chromium` 与 `npm run e2e`。
- [接口与权限](docs/api.md) · [OpenAPI](docs/openapi.yaml) · [实时协议](docs/realtime.md)
