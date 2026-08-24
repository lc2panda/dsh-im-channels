# Web Channel 外网部署指南 — Cloudflare Tunnel（正式方案）

> 本指南为**定案部署方案**（2026-08-24 上线验证），对应生产形态：
> `mharness.easy2ai.com` → CF 边缘 TLS → Named Tunnel「dsh-chat」→ 门禁网关 :3082 → 官方 GUI :3080
>
> 架构要点：公网入口是**门禁网关**（Token 门禁 + 流式反代 + 静态缓存），而非 GUI 直连——Token 是第一道门，
> 官方 GUI 的 browser-trust fence 由网关 Origin 改写透明处理。

---

## 一、前置要求

1. Cloudflare 托管的域名（本例 `easy2ai.com`）
2. 本机已运行：
   - 生产 dsh web（GUI :3080）
   - 门禁网关 :3082（启动方式见 §五；脚本位于开发文档层 `operations/deploy-gateway.mjs`）
3. cloudflared ≥ 2026.8（`brew install cloudflared`）

## 二、网关侧配置（cordis.yml / patch）

生产 profile patch（`~/.dsh/profiles/web/cordis.patch.yml`）：

```yaml
- id: dsh-im-plugin
  config:
    channels:
      web:
        port: 3081        # Web Channel API 层（进程内嵌模式）
        host: 127.0.0.1
        token: '<强随机Token>'
```

> ⚠️ **独立门禁网关模式**下（公网门面），`guiProxy` 由网关脚本注入（指向 :3080），
> **切勿**在进程内嵌配置里写 `guiProxy`（会自环）。两模式职责见 README「部署形态」。

## 三、Cloudflare Tunnel 全流程（实战步骤）

### 3.1 登录授权（一次性，需浏览器）

```bash
cloudflared tunnel login
# 自动弹出浏览器 → 选择域名 zone（easy2ai.com）→ 授权
# 成功后凭证落盘：~/.cloudflared/cert.pem
```

### 3.2 创建命名隧道

```bash
cloudflared tunnel create dsh-chat
# 输出：Created tunnel dsh-chat with id b56fea71-xxxx
# 凭证文件：~/.cloudflared/<tunnel-id>.json（保密！等同私钥）
```

### 3.3 绑定域名（自动创建 CNAME）

```bash
cloudflared tunnel route dns dsh-chat mharness.easy2ai.com
# 输出：Added CNAME mharness.easy2ai.com which will route to this tunnel
```

### 3.4 固定配置文件 `~/.cloudflared/config.yml`

```yaml
tunnel: b56fea71-2a30-4128-a2c9-be365a90516c   # 3.2 输出的 Tunnel ID
credentials-file: /Users/panda/.cloudflared/b56fea71-2a30-4128-a2c9-be365a90516c.json
protocol: http2          # 手机热点等 UDP 受限网络下比 QUIC 稳定
ingress:
  - hostname: mharness.easy2ai.com
    service: http://localhost:3082    # 指向门禁网关（Token 门禁在此）
  - service: http_status:404
```

### 3.5 启动与托管

```bash
# 前台试跑
cloudflared tunnel run dsh-chat

# 生产托管（launchd，崩溃自动拉起 + 开机自启）：
# ~/Library/LaunchAgents/com.dsh.cloudflared.plist
#   ProgramArguments: /opt/homebrew/bin/cloudflared tunnel run dsh-chat
#   RunAtLoad: true / KeepAlive: true / ThrottleInterval: 10
launchctl load ~/Library/LaunchAgents/com.dsh.cloudflared.plist
```

### 3.6 验证清单

```bash
curl -s https://mharness.easy2ai.com/api/health          # 经网关：{"status":"ok"}（免认证）
curl -s -o /dev/null -w "%{http_code}" https://mharness.easy2ai.com/api/chats   # 无 token → 401 ✅
# 浏览器打开根路径 → 门禁页（鲸鱼标识 + DeepSeek Harness + 移动端）
# 输入 Token → Cookie 7 天免输 → 官方 GUI（移动端自动响应式）
# WSS 验证：会话页实时流正常即 events.mux/events.host 101 放行
```

---

## 四、域名与 DNS 说明

- `cloudflared tunnel route dns` 自动在 CF DNS 创建 **CNAME `<subdomain> → <tunnel-id>.cfargotunnel.com`**（对用户隐藏）
- 换子域名：重复 3.3 指定新主机名 + config.yml ingress 同步
- 多入口：ingress 列表追加 hostname 条目即可（如 `api.easy2ai.com → :3081`）

## 五、安全模型（分层）

| 层 | 机制 | 说明 |
|----|------|------|
| 1 | CF 边缘 TLS + 隐藏源站 | 源站 IP 不暴露；DDoS 由 CF 吸收 |
| 2 | **门禁 Token**（网关） | Cookie/Bearer/query 三通道；无 Token 只见验证页；7 天免输 |
| 3 | GUI browser-trust fence | 防 DNS rebinding/跨站（网关已透明处理 Origin/Host）|
| 4 | 特权面 loopback 锁 | settings/凭据等仅限本机（官方安全设计，公网不可用属预期）|

**凭证保管**：`~/.cloudflared/cert.pem`（登录）、`~/.cloudflared/<id>.json`（隧道私钥）泄露 = 隧道被接管，立即 `cloudflared tunnel delete dsh-chat` 轮换。

## 六、故障排查速查

| 症状 | 处置 |
|------|------|
| 530 / Origin DNS error | 隧道连接断——查 `launchctl list \| grep cloudflared`；热点网络锁 `protocol: http2` |
| API 403 forbidden | fence 拦截——确认流量经门禁网关（Origin 改写）而非直连 3080 |
| settings unavailable | 特权面 loopback 锁（官方设计，公网预期行为） |
| 资源加载失败/插件加载失败 | 确认经网关（静态缓存+流式）而非直连；强刷清陈旧 shell |

## 七、下线/轮换

```bash
cloudflared tunnel delete dsh-chat        # 需先删除 DNS CNAME 或加 --force
# 轮换 Token：改 cordis.yml + 重启网关与 dsh web
```
