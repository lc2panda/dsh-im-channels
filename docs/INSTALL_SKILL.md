# DSH IM Plugin — AI 安装配置指引（Machine-Readable Install Skill）

> **本文件是给 AI Agent（DeepSeek Harness 等）执行的可自动化安装配置指引。**
> 人类用户无需阅读本文件——仓库根 `README.md` 是人类文档。
> AI 读取本文件后，按步骤顺序执行，遇【人类干预】检查点时**必须暂停并明确提示用户操作**，不得跳过或模拟。

## 适用范围

- 目标环境：macOS / Linux，已安装 Node.js ≥ 20 与 npm
- 目标产品：DeepSeek Harness（`dsh` CLI 已安装并至少成功启动过一次 `dsh web`）
- 交付能力：微信 iLink 通道 + Web Channel（浏览器接入，含公网部署可选）

## 步骤总览

| # | 步骤 | 自动化 | 人工干预 |
|---|------|--------|---------|
| 1 | 环境预检 | ✅ 全自动 | — |
| 2 | 构建插件 | ✅ 全自动 | — |
| 3 | 安装到 profile | ✅ 全自动 | — |
| 4 | 生成配置 | ✅ 全自动（Token 自动生成） | — |
| 5 | 启动 dsh web | ✅ 全自动 | — |
| 6 | 微信扫码登录 | ❌ | ✅【人类干预·必须】终端二维码扫码 |
| 7 | Web Channel 验证 | ✅ 全自动 | — |
| 8 | 公网部署（可选） | ⚠️ 半自动 | ✅【人类干预·必须】CF 浏览器授权 |

---

## 步骤 1：环境预检

逐项执行并校验输出；任何一项失败即停止并向用户报告缺失项与安装建议。

```bash
node --version            # 期望 ≥ v20
npm --version             # 期望 ≥ 10
dsh --version             # 期望存在（任意 rc 版本）；缺失 → 提示用户先安装 DeepSeek Harness
test -d ~/.dsh/profiles/web && echo "profile-ok"   # 期望 profile-ok
```

## 步骤 2：构建插件

```bash
cd <仓库根目录>
npm install                       # 安装依赖（含 devDeps esbuild 等）
node node_modules/typescript/bin/tsc -p tsconfig.json          # host 侧产物 → dist/
node scripts/build-client.mjs                                   # client 半区产物 → lib/client.js
node scripts/verify-client.mjs                                   # 期望输出 16/16 ALL PASS
```

检查点：`dist/index.js`、`dist/channels/web.js`、`lib/client.js` 三者必须存在，否则停止报告。

## 步骤 3：安装到 profile

方式 A（npm link，开发机推荐）：

```bash
cd ~/.dsh/profiles/web
npm install <仓库根目录的绝对路径>          # 或 npm link <包名> 后 link 成实体
```

方式 B（已在本机开发目录）：确认 `~/.dsh/profiles/web/node_modules/dsh-im-plugin` 解析到本包
（`node -e "console.log(require.resolve('dsh-im-plugin/package.json'))"` 于 profile 目录下执行）。

检查点：`~/.dsh/profiles/web/package.json` 的 `dsh.profile.bundles` 数组必须包含 `"dsh-im-plugin"`，缺失则手工加入。

## 步骤 4：生成配置

写入 `~/.dsh/profiles/web/cordis.patch.yml`（已存在则合并 `config` 段，勿覆盖用户已有 agent 配置）：

```yaml
- id: dsh-im-plugin
  config:
    channels:
      wechat: {}                # 微信通道：空对象 = 全默认
      web:
        port: 3081
        host: 127.0.0.1
        token: '<AI 生成：openssl rand -hex 16 输出值>'
```

规则：
- Token 必须随机生成（`openssl rand -hex 16`），禁止硬编码示例值
- 若用户已有该文件：仅合并/追加缺失键，保留用户自定义（agent/model 等）
- 写入前备份原文件为 `cordis.patch.yml.bak-<时间戳>`

## 步骤 5：启动 dsh web

```bash
# 若已有实例在跑：提示用户将重启（会中断其现有会话），获得确认后执行
pkill -f "dsh web" ; sleep 2
nohup dsh web > /tmp/dsh-web.log 2>&1 &
sleep 10
```

检查点：
```bash
grep -E "\[im/web\] 监听|\[im/wechat\]" /tmp/dsh-web.log   # 两通道启动日志
curl -s http://127.0.0.1:3081/api/health                    # 期望 {"status":"ok"}
```

## 步骤 6：【人类干预·必须】微信扫码

**此步骤无法自动化**——微信登录需账号本人扫码确认。

1. 读取 `/tmp/dsh-web.log` 中 `Scan this QR code in WeChat: <url>` 行
2. 将该 URL 呈现给用户（终端二维码已由 SDK 渲染；AI 可额外给出 URL 让用户用手机微信打开）
3. **等待**日志出现 `[im/wechat] 登录成功`（轮询，超时 3 分钟提示重试步骤 5）
4. 凭证持久化于 `~/.wechatbot/`，后续重启免扫码

## 步骤 7：Web Channel 验证

```bash
TOKEN=<步骤4写入的 token>
curl -s http://127.0.0.1:3081/api/health                         # ok
curl -s -o /dev/null -w "%{http_code}" "http://127.0.0.1:3081/api/chats?userId=ai-check&token=$TOKEN"   # 200
```

向用户报告：本机访问 `http://127.0.0.1:3081/mobile`（Token: $TOKEN）。

## 步骤 8（可选）：公网部署 — Cloudflare Tunnel

前置：域名已托管 Cloudflare；本机 cloudflared 已安装。

### 8.1【人类干预·必须】CF 授权

```bash
cloudflared tunnel login        # 输出授权 URL → 用户浏览器打开 → 选择域名 zone → 点授权
# 轮询等待 ~/.cloudflared/cert.pem 出现（超时 5 分钟）
```

### 8.2 创建隧道 + 域名路由（全自动）

```bash
cloudflared tunnel create dsh-chat
cloudflared tunnel route dns dsh-chat <用户指定的子域名>
```

### 8.3 写配置并启动

`~/.cloudflared/config.yml`：
```yaml
tunnel: <8.2 输出的 Tunnel ID>
credentials-file: /Users/<user>/.cloudflared/<Tunnel ID>.json
protocol: http2
ingress:
  - hostname: <子域名>
    service: http://localhost:3082      # 指向门禁网关（Token 门禁层）
  - service: http_status:404
```

门禁网关（独立进程，Token 与步骤 4 一致）：
```bash
GATE_PORT=3082 GATE_TOKEN=$TOKEN GATE_GUI=http://127.0.0.1:3080 \
  node <开发文档层>/operations/deploy-gateway.mjs &
```

隧道：
```bash
nohup cloudflared tunnel run dsh-chat > /tmp/cloudflared.log 2>&1 &
```

### 8.4 验证

```bash
curl -s https://<子域名>/api/health                     # ok
curl -s -o /dev/null -w "%{http_code}" https://<子域名>/api/chats?userId=x   # 401（门禁生效）
```

向用户报告最终地址 `https://<子域名>` 与 Token；建议 launchd 托管（模板见开发文档层）。

## 失败处理总则

| 症状 | 处置 |
|------|------|
| 步骤 2 构建失败 | 贴出完整错误；常见：缺 typescript（`npm i -D typescript`）|
| 步骤 5 插件加载报错 | 读 /tmp/dsh-web.log 中 dsh-im-plugin 段；版本兼容问题上报而非猜测修复 |
| 步骤 6 扫码超时 | 重新执行步骤 5（SDK 自动重出新码）|
| 步骤 8 公网 403 | 确认流量经门禁网关（:3082）而非直连 :3080——fence 需网关 Origin 改写 |
| settings 页 unavailable | 官方 loopback 安全设计，公网预期行为，非故障 |
