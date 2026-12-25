# 控制端 API v1

统一前缀 `/api/v1`，JSON 直接返回对象或数组，错误为 `{error:string, code?:string}`，空成功返回 `{ok:true}`。所有 ID 为不透明字符串，时间为 ISO 8601 UTC，游标与版本为整数。网页同源 HttpOnly Cookie，安卓登录、初始化时额外传 `client:"android"`，后续用 `Authorization: Bearer <accessToken>`。变更请求使用 `Content-Type: application/json`。安卓用 `https://localhost` 作为本地 origin，地址须为 HTTPS，所有 WebSocket 使用 WSS。跨域请求不携带 Cookie。

## 身份与账号

- `GET /setup/status` → `{initialized}`。`POST /setup/init` 接收 `{setupToken,name,email,password,siteTitle?,client?}`，密码至少 12 字符，成功与登录同响应。`POST /auth/login` 接收 `{email,password,code?,client?}`，需要两步验证时返回 401 `code:"totp_required"`，携带动态码或备用码再次提交。
- 登录、初始化、`POST /auth/refresh`（请求 `{refreshToken}`，轮换凭据）及 `GET /me` 返回 `{user,siteTitle,settings,accessToken?,refreshToken?}`。`POST /auth/logout` 退出。`GET /sessions` 返回 `[{id,device,ip,createdAt,current}]`，`DELETE /sessions/{id}` 撤销本账号设备。
- `PUT /settings` 保存 `{defaultServerId:string,autoOpen:boolean,fontSize:number}`。`POST /auth/totp/setup` 传 `{password}` 返回 `{secret,uri}`。`POST /auth/totp/enable` 传 `{code}` 返回 `{backupCodes:string[]}`，仅展示一次。`POST /auth/totp/disable` 传 `{password,code}`。
- User 为 `{id,name,email,role,groupId,status,serverIds:string[],includeFutureHosts,permissions:string[],twoFactorEnabled,hostCount,automations?}`，角色 `Owner/Admin/Member/Viewer`，状态 `active/paused`。`automations` 列出与成员相关的在用或暂停凭证 `{id,name,task,issued}`，`issued` 表示由该成员签发。Owner 全权。其余以显式权限为准，支持 `server:read,server:all,docker:read,docker:restart,docker:pull,docker:all,bash:exec,notes:read,notes:all,token:manage,team:admin,audit:read`。`*:all` 涵盖同类操作。主机范围独立检查。`includeFutureHosts:true` 覆盖所有主机，false 且 `serverIds:[]` 表示零访问。
- `GET /groups`、`POST /groups {name,description?}`、`PATCH /groups/{id} {name?,description?}`、`DELETE /groups/{id}?targetGroupId=` 与 `POST /groups/{id}/members {userIds}` 管理工作组（`{id,name,description,memberCount}`）；删除含成员的工作组须指定迁移目标，且至少保留一个工作组。`GET /members` 返回 `{items:User[],totalHosts:number}`，`POST /members` 传 `{name,email,password,groupId,role,serverIds,includeFutureHosts,permissions}`，`PATCH /members/{id}` 只提交编辑过的字段（可含 status），`DELETE /members/{id}` 移除。
- `GET /tokens` 返回 `{items:Token[],totalHosts:number}`，Token 为 `{id,name,owner,ownerId?,issuerId,purpose,task,serverIds,scopes,expiresAt,status,createdAt,hostCount,lastUsedAt,useCount}`，状态 `active/paused/revoked/expired`。`POST /tokens` 传 `{name,owner,ownerId?,purpose,task,serverIds,scopes,expiresAt}`，返回 `{token,secret}`。scopes 使用主机、备忘、Docker、Bash 权限，两项数组均必填非空。`PATCH /tokens/{id} {status}` 暂停/恢复，`DELETE /tokens/{id}` 永久吊销。

## 主机、备忘与审计

- `GET /servers` 返回 Server 数组。`POST /servers` 接收 `{name,ip,mode:"ssh"|"agent",port?,username?,password?,privateKey?,fingerprint?,region?,provider?,expireDate?,lat?,lng?}`。SSH 模式要求用户名、凭据与主机公钥 SHA256 指纹。探针模式可选配同样的 SSH。返回 `{server,installCommand?}`。`POST /servers/{id}/enrollment` 轮换注册凭据，旧探针立即断开，返回 `{installCommand}`。`DELETE /servers/{id}` 删除。`GET /servers/directory` 返回 `[{id,name,ip}]`。
- Server 含 `{id,name,ip,mode,port,username,region,provider,expireDate,lat?,lng?,status,sampledAt?,metrics?}`，状态 `pending/connecting/online/offline/ssh-only`，仅 online 渲染当前值。metrics 为 `{cpu,mem,load,cpuCores,cpuModel,os,kernel,memTotal,uptime,netUp,netDown,disks:[{mount,total,used,pct}]}`，使用百分数、字节、秒、字节/秒，load 为 1 分钟负载。`/ws/events` 发送 `{type:"servers"}`，收到后刷新列表。
- `GET /notes?serverId=` 返回 Note 数组。Note 为 `{id,serverId,title,content,category,pinned,version,updatedAt,deletedAt?}`。`POST /notes` 传 `{serverId,title,content,category,pinned}`，`PUT /notes/{id}` 同上加 version，`DELETE /notes/{id}?version=N`，冲突 409。`GET /notes/snapshot?since=N` 返回 `{items:Note[],cursor:number}` 含删除记录。权限范围变化后须重新获取全量快照。
- `GET /search?q=` 返回 `{servers:Server[],notes:Note[],containers:Container[]}`。`GET /audit?serverId=` 返回 `[{id,actor,action,target,serverId,ip,createdAt}]`，不记录凭据和备注内容。

## 终端与 Docker

- `POST /ws-ticket` 返回 `{ticket}`，网页也可直接使用 Cookie。安卓 WSS URL 加 `ticket` 一次性短时票据。`/ws/ssh/{serverId}` 与 `/ws/docker/{containerId}/exec?serverId=...&shell=/bin/sh` 协议相同，客户端用二进制帧发 UTF-8 输入，文本帧发 `{"type":"resize","cols":80,"rows":24}`。服务端输出二进制数据，错误为文本。`/ws/docker/{containerId}/logs?serverId=...` 输出日志。
- `GET /docker/{serverId}` 返回 `{containers,images,networks,volumes,settings}`。Container 含 `{id,serverId,name,image,status,exitCode,ports:string[],cpu?,mem?,memLimit?,env:string[],mounts:[{source,destination,rw}],createdAt}`，状态 `running/paused/stopped/exited`。资源通用 `{id,name,serverId,usedBy:string[],system:boolean,driver?,size?,mountpoint?,subnet?,gateway?}`。settings 为 `{registryMirrors:string[]|null,draft:string[],dockerVersion,dataRoot}`。`PUT /docker/{serverId}/mirrors {draft:string[]}` 仅保存草稿。
- `POST /docker/{serverId}/action` 传 `{kind:"containers"|"images"|"networks"|"volumes",id,action}`，容器支持 start/stop/restart/pause/unpause/remove，其余支持 remove，镜像 pull 使用镜像名作为 id，可传 registryId。批量逐项操作并显示失败原因。
- `GET /registries` 返回 `[{id,name,url,user,remark}]`；`POST /registries` 传 `{name,url,user,password,remark}`，`DELETE /registries/{id}` 删除。

## Android 原生插件

Capacitor `registerPlugin('OfflineNotes')`，`status()` 返回 `{serverUrl,locked,cursor,count,email,updatedAt}`，`configure({serverUrl,locked?})` 设置 HTTPS 地址与锁，`saveSession({email,refreshToken})`、`session()` → `{email,refreshToken}`，`apply({items,cursor,directory,full})` 原子同步，`read()` 验证后返回 `{items,directory}`，`clear({logout:boolean})` 清除缓存，logout 为 true 时同时删除会话。访问令牌只放内存。401/403 终态、退出及切号清除缓存，超时保留。启动刷新遇到纯网络失败时展示离线只读备注。
