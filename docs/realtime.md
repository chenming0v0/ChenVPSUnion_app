# 实时连接与探针协议

浏览器同源握手携带会话 Cookie。安卓先用访问令牌请求 `POST /api/v1/ws-ticket`，再把一次性票据放入握手查询参数 `ticket`。票据有效期 30 秒，首次使用即删除。控制端对事件订阅和终端重复核验会话、令牌与主机权限，设备正常续期后仍可保持连接。

## 客户端

| 通道 | 行为 |
| --- | --- |
| `/ws/events` | 接收 JSON 消息。`servers` 刷新授权主机，`notes` 刷新备忘版本，`permissions` 重新读取账号与范围。每 15 秒通过 Ping 检测连接。 |
| `/ws/ssh/{serverId}` | `bash:exec` 权限。主机密钥与保存的 SHA256 指纹一致后申请 `xterm-256color` PTY。 |
| `/ws/docker/{containerId}/exec?serverId=...&shell=/bin/sh` | `docker:all` 权限，可选 `/bin/bash`，启用容器 TTY 和标准输入输出。 |
| `/ws/docker/{containerId}/logs?serverId=...` | `docker:read` 权限。首先读取最近 400 行，随后跟随日志流，按 UTF-8 增量解码。 |

终端二进制帧承载原始字节。窗口变化发文本帧 `{"type":"resize","cols":100,"rows":30}`。控制端错误通过文本帧返回。关闭终端会释放 SSH 会话或通知探针结束对应流。

## Linux 探针

安装时在主机生成 32 字节随机数并用无填充 URL-safe Base64 编码，保存在仅服务可读的密钥文件。`POST /api/v1/agent/enroll` 提交 `{id,token,agentDigest}`，其中 `agentDigest` 是对文件中的令牌文本做 SHA-256 后的无填充 URL-safe Base64。注册事务以摘要替换一次性令牌摘要。

探针使用 `Authorization: Bearer <agent-key>` 主动连接 `/ws/agent/{id}`。连接只接收来自已登记主机的凭据，断线后按 1 到 60 秒指数退避重连。帧定义在 `protocol/protocol.go`。

| 帧类型 | 方向 | 数据 |
| --- | --- | --- |
| `sample` | 探针 → 控制端 | 每 5 秒上报 `metrics`。计数、百分比、内存和磁盘通过校验时更新采样时间，30 秒没有有效采样即断开。 |
| `index` | 探针 → 控制端 | 每 15 秒提交容器搜索摘要，控制端仅在内存索引名称、镜像、状态等基础信息。 |
| `inventory`、`action` | 控制端 → 探针 | 按 `id` 对应一次请求，返回 `result`，可附带 `inventory` 或 `error`。 |
| `exec`、`logs` | 控制端 → 探针 | 发起带 `id` 的流，指定 `container` 和可选 `shell`。 |
| `input`、`resize`、`cancel` | 控制端 → 探针 | 复用流 ID，分别携带 Base64 编码的字节 `data`、窗口对象 `size` 或结束通知。 |
| `data`、`end` | 探针 → 控制端 | 按流 ID 发送输出或终止状态。 |

首次采样前主机为 `pending`，已连接且等待首帧为 `connecting`。断开后，曾有采样的主机为 `offline`，只返回最后采集时间。`ssh-only` 独立显示，在线率以监控主机为分母。
