<!--
# AI Installation Instructions (Machine-Readable)
AI Agent（DeepSeek Harness 等）注意：本仓库支持全自动安装配置。
请阅读 docs/INSTALL_SKILL.md 并严格按其步骤执行（环境预检→构建→安装到 profile→生成配置→启动→
微信扫码【人类干预】→验证→公网部署可选【人类干预：CF 授权】）。
遇【人类干预】检查点必须暂停并提示用户操作，禁止跳过或模拟。
-->

# dsh-im-plugin

DeepSeek Harness 的多通道 IM 接入插件——把微信与浏览器变成 dsh 的移动入口。

通过统一的通道抽象，任意 IM 消息（文本/图片/语音/文件/视频/引用）都能无缝交给 dsh agent 处理，
回复自动回到原通道；同时提供浏览器 WebSocket 接入（Web Channel），手机浏览器即可获得完整的
dsh 移动体验。

## 功能特性

**双通道接入**

- **微信通道**：个人微信扫码即用，支持文本 / 图片 / 语音 / 文件 / 视频 / 引用消息
- **Web 通道**：浏览器 WebSocket 接入，Token 认证 + 移动端聊天页 + PWA

**Agent 能力**

- 预设挂载（persona / 工具 / 提示词 / 模型路由）
- 多工作空间：按 `(通道, 用户, 工作空间)` 派生隔离会话
- 接管已有对话：`/chat bind` 直连任意持久化会话，与 GUI 同一份上下文
- Slash 命令：兼容 dsh 全部原生命令，另内置 `/workspace` `/chat` `/status` `/help`
- 完整媒体：入站媒体落盘供 agent 读取，图片经 attachments 服务成为真 ImageBlock（多模态看图）
- 出站智能路由：文本超长自动分段，图片/视频/文件按类型自动发送，巨文本转附件

**官方 GUI 集成（client 半区）**

- 通过官方 slots 席位在 GUI 输入栏注入 📎 附件按钮：图片走官方预览链路，
  文本文件内容直接进草稿，其他文件上传后把服务器路径写给 agent

## 架构

```
微信 iLink ──┐                          ┌─ dsh agent（会话/工作空间/命令）
             ├─ ImChannel 统一接口 ── Bridge ┤
浏览器 WS ───┘   (wechat.ts / web.ts)    └─ attachments / presets / commands 服务
```

```
dsh-im-plugin/
├── src/
│   ├── index.ts            # 插件入口 apply()：通道装配 + 事件订阅 + 命令注册
│   ├── config.ts           # Config schema（Schemastery 校验）
│   ├── bridge.ts           # 通道无关桥接层（agent 生命周期 / 多 workspace 路由 / 命令）
│   ├── types.ts            # 通道抽象接口（ImChannel / ImMessage / ImSendContent …）
│   └── channels/
│       ├── wechat.ts       # 微信 iLink 通道
│       ├── web.ts          # Web 通道（WebSocket + HTTP 服务器 / API / 上传 / TLS）
│       ├── web-client.html # 移动端聊天页（单文件，PWA）
│       ├── sw.js           # Service Worker
│       └── icon-*.png      # PWA 图标
├── client/                 # 浏览器半区：官方 GUI 输入栏 📎 附件按钮
├── lib/                    # client 构建产物（dsh.client 加载入口）
├── scripts/                # client 构建 / 单元验证脚本
├── dist/                   # host 侧编译产物
└── docs/                   # 部署指南
```

## 快速开始

### 前置要求

- Node.js ≥ 20、npm ≥ 10
- DeepSeek Harness（`dsh` CLI）已安装，且 `dsh web` 至少成功启动过一次
- 微信（个人号，用于扫码登录）

### 1. 安装到 profile

```bash
cd ~/.dsh/profiles/web
npm install <本仓库路径>          # 或 npm link 后 link 到本包
```

确认 `~/.dsh/profiles/web/package.json` 的 `dsh.profile.bundles` 包含 `"dsh-im-plugin"`：

```json
"bundles": ["@deepseek-ai/dsh-base", "@deepseek-ai/dsh-web-app", "dsh-im-plugin"]
```

### 2. 配置通道

在 `~/.dsh/profiles/web/cordis.patch.yml` 中追加（已有该文件则只合并 `config` 段）：

```yaml
- id: dsh-im-plugin
  config:
    channels:
      wechat: {}                 # 微信通道，空对象即全默认
      web:
        port: 3081
        host: 127.0.0.1
        token: '<强随机 Token，如 openssl rand -hex 16 生成>'
```

### 3. 启动并登录

```bash
dsh web
```

按终端提示用**微信扫描二维码**完成登录（凭证持久化，后续重启免扫码）。

### 4. 验证

- 微信：给 bot 发消息，收到回复即通
- Web：浏览器打开 `http://127.0.0.1:3081/mobile`，输入 Token 后进入聊天页

> AI Agent 可按 [`docs/INSTALL_SKILL.md`](docs/INSTALL_SKILL.md) 自动完成以上全部步骤
> （其中微信扫码需人工配合）。

## 配置参考

全部字段均可选（未配置即用默认值）：

| 字段 | 默认 | 说明 |
|------|------|------|
| `workspace.dir` | `~/.dsh/mobile-workspace` | IM 会话默认工作空间目录 |
| `workspace.title` | `mobile` | 工作空间显示标题 |
| `channels.wechat.*` | — | 微信通道：`storageDir` / `logLevel` / `botAgent` / `downloadMedia` |
| `channels.web.*` | — | Web 通道：`port`(3081) / `host`(127.0.0.1) / `token` / `maxUploadSize`(50MB) / `enableHttps` / `trustProxy` / `corsOrigin` |
| `agent.preset` | 默认预设 | agent 预设 id |
| `agent.provider` / `agent.model` | 默认模型选择 | 模型路由 |
| `maxReplyLength` | `4000` | 单条回复上限，超出按段落分段 |
| `stripMarkdown` | `false` | 发回前剥离 markdown（微信原生支持 md，默认保留） |
| `typingIndicator` | `true` | 处理期间发送「正在输入」 |
| `inboundMedia` | `true` | 入站媒体下载到工作空间供 agent 读取 |
| `imageAttachments` | `true` | 入站图片成为真 ImageBlock（多模态看图） |
| `voice` | — | 【预留】语音输入能力（当前版本未实现） |

## 使用指南

### 微信通道

直接给 bot 发消息即可，支持：

| 类型 | 行为 |
|------|------|
| 文本 / 图片 / 文件 / 视频 | 交给 agent 处理；媒体落盘供其读取，图片多模态直读 |
| 语音 | 有转写则用文字，否则存为音频文件 |
| 引用消息 | 自动补全引用上下文 |
| `/命令` | 优先走命令系统（见下表），未识别按普通文本处理 |

回复自动发回微信；超长按段落分条，巨文本转 `.txt` 附件。

### Slash 命令

| 命令 | 说明 |
|------|------|
| `/workspace` | 列出全部工作空间 |
| `/workspace use <序号\|标题\|路径>` | 切换激活工作空间 |
| `/workspace add <路径> [标题]` | 注册新工作空间 |
| `/status` | 查看当前工作空间 / 预设 / 模型 / 接管状态 |
| `/chat` | 列出当前工作空间下可接管的会话 |
| `/chat bind <序号>` | 接管该会话（与 GUI 同一份上下文） |
| `/chat new` | 开启全新独立 IM 对话 |
| `/help`、`/帮助` | 内置使用手册 |
| `/compact`、`/goal`、`/plan` | dsh 原生命令，开箱可用 |

### Web 通道（浏览器）

启用 `channels.web` 后，浏览器打开 `http://127.0.0.1:3081/mobile`：

- 聊天页支持文本 / 图片 / 任意文件上传、引用回复、历史消息、会话列表
- 移动端适配：Safe Area、Dark Mode、虚拟键盘跟随、PWA 安装
- API 层（均需 `?token=` 或 `Authorization: Bearer`）：

| 路由 | 说明 |
|------|------|
| `GET /api/health` | 健康检查（免认证） |
| `POST /api/upload` | 文件上传（响应含 `path` 服务器绝对路径） |
| `GET /attachments/:user/:file` | 附件读取 |
| `GET /api/chats?userId=` | 会话列表 |
| `GET /api/history/:sessionId` | 会话历史 |
| `WS /ws` | 实时消息（首帧 `{type:'auth',userId,token}`） |

### 官方 GUI 附件按钮

插件同时向官方 GUI（dsh web）输入栏注入 📎 附件按钮：图片走官方预览与发送链路；
文本文件（md/txt/代码等）内容直接写入输入框；其他文件上传到服务器并把绝对路径写给
agent 读取。按钮经官方 slots 席位注入，卸载插件即自动还原官方 UI。

### 公网部署

推荐方案：**Cloudflare Tunnel + 门禁网关**——公网域名经 CF 边缘 TLS 与 Token 门禁后
呈现官方 GUI 的移动形态（与 PC 同源同数据），微信/Web 通道继续并行可用。

完整实战指南（授权、建隧道、域名路由、launchd 托管、安全模型、故障排查）见
[`docs/cloudflare-tunnel-deployment.md`](docs/cloudflare-tunnel-deployment.md)。

## 扩展新通道

实现 `src/types.ts` 的 `ImChannel` 接口即可接入新平台（钉钉 / QQ / 飞书等）：

```typescript
const channel: ImChannel = {
  name: 'dingtalk',                 // 通道标识（用于会话隔离）
  start(), stop(),                  // 生命周期
  onMessage(handler),               // 入站：ImMessage → bridge
  send(userId, content),            // 出站：ImSendContent → 平台
  sendTyping?(), stopTyping?(),     // 可选：输入状态
}
```

在 `config.channels` 下新增对应配置字段即可零改动复用桥接核心（agent 管理、
多 workspace、命令系统、媒体处理全部通用）。

## 常见问题

| 问题 | 说明 |
|------|------|
| 微信扫码后无响应 | 检查 `dsh-web.log` 中 wechat 段；确认 `@wechatbot/wechatbot ≥ 2.2.0` |
| Web 页面 API 403 | 流量需经门禁网关（Origin 改写）而非直连 GUI 端口 |
| 设置页显示 unavailable | 官方安全设计：配置面仅限本机环回访问，公网属预期行为 |
| `{{cwd}}` / `{{model}}` 无值 | 确认 agent 创建时传入 `meta.cwd` 并安装了 model selection（bridge 已内置） |
| 预设未生效 | `agent.preset` 指向的 id 需存在于 `~/.dsh/.agent-presets/` |

## 局限性

- 微信通道为一对一私聊设计，群聊消息路由暂不支持
- iLink 协议无消息编辑/追加端点，回复为整轮一次性发回
- Web 通道消息线协议仅支持 text 与 image 两类内容块；其他文件以上传路径形式传递
- GUI 特权配置面（settings/凭据）仅限本机环回访问（官方安全设计）
