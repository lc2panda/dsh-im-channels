<!--
# AI Installation Instructions (Machine-Readable)
AI Agent（DeepSeek Harness 等）注意：本仓库支持全自动安装配置。
请阅读 docs/INSTALL_SKILL.md 并严格按其步骤执行（环境预检→构建→安装到 profile→生成配置→启动→
微信扫码【人类干预】→验证→公网部署可选【人类干预：CF 授权】）。
遇【人类干预】检查点必须暂停并提示用户操作，禁止跳过或模拟。
-->

# dsh-im-plugin

DeepSeek Harness 的 IM（即时通讯）接入插件，支持在个人微信中无缝接管使用 dsh。

通道架构经过抽象，微信 iLink 是第一通道，后续可无损扩展至钉钉、QQ 等其他 IM。

## 版本

- 插件：0.3.0（预设 / 命令 / 多 workspace / 接管会话 / 完整媒体 / 原生 markdown）
- **Web 通道：0.1.0（浏览器 WebSocket 接入 + 独立移动端 UI，与微信通道并列）**
- 支持 dsh：0.1.0-rc.7+
- 微信通道：@wechatbot/wechatbot 2.2.0+（腾讯 iLink Bot API）

## 核心能力（已完整实现）

| 能力 | 实现方式 |
|------|----------|
| **Agent 预设** | `ctx.agentPresets.mount()` 挂载默认预设（persona/工具/提示词） |
| **Slash 命令** | `ctx.commands.execute()` 无缝兼容 dsh 全部命令，另内置 `/workspace` `/chat` `/status` `/帮助` |
| **多 workspace** | 按 `(channel, user, workspace)` 派生隔离 session，`workspaceRegistry.create/attachSession` 管理归组 |
| **接管已有对话** | `agents.resume()` 复起任意持久化 session，承担 `/chat bind` 模式，与 GUI/web 支持同一份上下文 |
| **完整媒体** | 图片/语音转文字/文件/视频下载至 workspace、引用提取、出站自动路由（image/video/file/url） |
| **输入状态** | `sendTyping/stopTyping`（企业微信平台特性） |
| **原生 markdown** | 微信原生支持 md 渲染，默认保留原始文本（`stripMarkdown: false`） |
| **超长分段** | 超过单条字符上限自动按段落切多条，巨长再转 `.txt` 附加文件 |
| **一次性回发** | iLink 协议无编辑/追加端点，整轮完成后一次性发回（避免多段刷屏） |
| **Web 通道** | 浏览器 `ws://`/`wss://` 双向接入；自带独立移动端聊天 UI（Safe Area/Dark Mode/PWA）；全消息类型 + 历史/会话列表 API + Token 认证 |

## 目录结构

```
dsh-im-plugin/
├── src/
│   ├── index.ts            # 插件入口 apply() + 事件订阅 + 命令注册
│   ├── config.ts           # Config schema（schemastery 校验）
│   ├── bridge.ts           # 通道无关桥接层（agent 管理 + 多 workspace 路由 + 命令执行）
│   ├── types.ts            # 通道抽象接口（ImChannel / ImMessage / ImAttachment / ImSendContent）
│   └── channels/
│       ├── wechat.ts       # 微信 iLink 通道（实现 ImChannel）
│       ├── web.ts          # Web 通道：WS+HTTP 服务器 / 历史·会话 API / 上传 / TLS
│       ├── web-client.html # 移动端聊天 UI（单文件，内联 CSS/JS）
│       ├── sw.js           # PWA Service Worker（静态壳离线缓存）
│       └── icon-*.png      # PWA 图标（192/512）
├── dist/                   # @deepseek-ai/dsh-lib build 插件的完整产物
├── client/                 # 浏览器面（dsh.client）：官方 GUI 输入栏 📎 附件按钮（composer-attach.tsx）
├── lib/                    # client 构建产物（__ModuleLoader__.load 工厂形态，exports["./client"] 指向此处）
├── scripts/                # client 构建（esbuild）与产物单元验证脚本
├── docs/                   # cloudflare-tunnel-deployment.md（外网部署正式指南）
└── package.json
```

> 开发过程文档（调研/作战日志/测试脚本/运维资产）已迁至独立文档层 `../dsh-im-plugin-dev-docs/`，保持插件仓库纯净。

## 官方 GUI 附件按钮（client 半区，v2）

通过官方 slots 席位 `conversation.input.attachments` 注入 📎 按钮（`priority: -1` 遮蔽官方 occupant，
插件卸载即自动回归官方实现）。v2 两项裁决：

- **按钮 dock 至输入卡底部工具行**：mount 后结构探测 `[data-composer-card] → [data-input-scroll]
  → nextElementSibling(工具行) → firstElementChild(tools)`，以 React `createPortal` 挂入（卸载自动回收）；
  任一环缺失则回退席位原位渲染并 `console.warn`（不白屏）。样式对齐官方 `＋` 工具按钮（28px 圆形）。
- **任意文件分流**：`image/*` 走席位 `onAddImages` 官方链路（四重限额不变）；文本类
  （MIME text/ ∪ 扩展名白名单 ∪ 无扩展名 ≤1MB UTF-8 fatal 试探）且 ≤512KB 经 `readAsText`
  追加写入输入框草稿（native setter + input 事件，React 受控组件标准外部写值法）；其余二进制
  POST `/api/upload` 后把 `[附件已上传] … 服务器路径: …` 写进草稿。错误一律页面内 toast，不静默。

- 源：`client/composer-attach.tsx`（唯一事实源）｜产物：`lib/client.js`（`window.__ModuleLoader__.load` 形态）
- 接入链：`package.json > dsh.client {platform:"web", inject:[runtime, locale]}` + `exports["./client"]` →
  `@deepseek-ai/dsh-client-modules` node 半区扫描 loader entry `dsh-im-plugin` → 哈希入
  `window.__DSH_BOOT__` → 伺服 `/plugins/dsh-im-plugin/client.js`。**包级声明变更需重启 dsh 生效**；
  之后仅改产物内容可经 client-hmr 热更（rev 变化）。
- 构建 / 验证：`pnpm run build:client && pnpm run typecheck:client && node scripts/verify-client.mjs`
  （沙箱内 pnpm 钩子触发隐式 install 会因私包 404 失败时，直接调 `node scripts/build-client.mjs` 与
  `node_modules/.bin/tsc -p tsconfig.client.json`）
- 考证依据：`.audit/research-v2/ETA_INPUT_CAPABILITY.md`（席位契约 §5.2、wire 白名单 §4.1、
  InputBar DOM 结构 :3974-4069）


## 快速开始

### 1. 安装到 profile

```bash
cd ~/.dsh/profiles/web
# 若已通过 npm link / pnpm add 安装，检查 node_modules/dsh-im-plugin 是否指向本包

# 体验最新 build：
bump=`date +%s` # 以最新 src 构建
cd /Users/panda/Desktop/dsh/dsh-im-plugin && npx tsc -p tsconfig.json && cd -
```

### 2. 配置 profile

在 `~/.dsh/profiles/web/package.json` 的 `bundles` 中确认含 `dsh-im-plugin`：

```json
"bundles": [
  "@deepseek-ai/dsh",
  "dsh-im-plugin"
]
```

### 3. 启动 dsh

```bash
dsh web
# 或先用 TUI / headless 测试：dsh headless / dsh tui
```

按终端提示用微信扫描二维码登录。

## Web Channel 使用指南（浏览器接入）

### 启用

在 profile patch（`~/.dsh/profiles/web/cordis.patch.yml`）中为插件追加：

```yaml
- id: dsh-im-plugin
  config:
    channels:
      web:
        port: 3081            # Web Channel 独立端口（与 GUI 3080 并行）
        host: 127.0.0.1       # 外网部署保持回环，交由反向代理对外
        token: '<强随机Token>' # 必填；客户端首帧认证 + HTTP API Bearer 认证共用
```

重启 `dsh web` 后，日志打印访问地址。浏览器打开：

```
http://127.0.0.1:3081/mobile
```

首次进入输入 Token 与用户 ID（localStorage 持久化），即得独立移动端聊天界面。

> **两种部署形态**（按需选择）：
> - **进程内嵌模式**（本节）：:3081 直接提供自建 IM 聊天页 + API 层
> - **门禁网关模式**（当前生产形态）：独立网关进程以 `guiProxy` 指向 :3080，公网域名经 Token 门禁后呈现**官方 GUI 移动形态**（推荐，见下方「外网部署」）；此模式下 :3081 仅作 API 层

### 功能

- **消息**：文本 / 图片 / 文件 / 视频 / 语音上传（multipart → `.im-attachments/<userId>/`）、引用回复（长按菜单）、出站图片/视频/文件自动转下载链接
- **会话**：侧边栏列表与 `/chat bind 序号` 同源索引、`/chat new` 开新会话、历史消息分页加载
- **命令**：全部 IM 命令可用（`/help` `/workspace` `/status` `/compact`…）
- **体验**：Safe Area 刘海屏适配、Dark Mode、虚拟键盘跟随（Visual Viewport）、断线指数重连、打字指示
- **PWA**：可安装到主屏、静态壳离线缓存（Service Worker）

### API 一览（均需 `?token=` 或 `Authorization: Bearer`）

| 路由 | 说明 |
|------|------|
| `GET /mobile` | 移动端页面（免认证） |
| `GET /api/health` | 健康检查（免认证） |
| `POST /api/upload` | multipart 单文件上传（响应含 `path` 服务器绝对路径，GUI 客户端写进草稿供 agent 读取） |
| `GET /attachments/:user/:file` | 已上传附件读取 |
| `GET /api/chats?userId=` | 会话列表（与 `/chat bind` 序号同源） |
| `GET /api/history/:sessionId?offset&limit` | 会话历史（user/assistant 消息） |
| `ws://…/ws` | WebSocket（首帧 `{type:'auth',userId,token}`） |

### 外网部署（定案：Cloudflare Tunnel + 门禁网关）

生产形态：`mharness.easy2ai.com`（CF 边缘 TLS）→ Named Tunnel「dsh-chat」→ **门禁网关 :3082**（Token 门禁 + 流式代理 + 静态缓存）→ 官方 GUI :3080。

- 完整实战指南（授权/建隧道/DNS 路由/launchd 托管/安全模型/故障排查）：[`docs/cloudflare-tunnel-deployment.md`](docs/cloudflare-tunnel-deployment.md)
- 门禁网关脚本与 Token 凭证：独立开发文档层 `dsh-im-plugin-dev-docs/operations/`
- 安全模型四层：CF 边缘 TLS → 门禁 Token → GUI fence（网关透明处理）→ 特权面 loopback 锁（settings 公网不可用属官方设计）

> 历史方案调研（国内云厂商/自建 frp/组网/TOP3 评分矩阵）：开发文档层 `research-v2/THETA_DEPLOYMENT_ALTERNATIVES.md`


## 内置 DSH 命令（迁移 GUI 可用）

| 命令 | 说明 |
|------|------|
| `/workspace` | 列出全部工作空间（编号 / 标题 / 路径 / 会话数 / 当前激活 ✅） |
| `/workspace use <序号\|标题\|路径>` | 切换激活工作空间（下一条消息将进入该空间的新会话） |
| `/workspace add <路径> [标题]` | 注册新工作空间（路径+可选标题） |
| `/status` | 查看当前激活工作空间、预设、模型、是否接管某对话 |
| `/chat` | 列出当前工作空间下可接管的会话（**已剔除归档**；名字与 web 端一致——`sessionTitle` 服务的 `session/title` 快照；含事件数、live 状态、当前绑定） |
| `/chat bind <序号\|前缀>` | 接管该会话（**绑定前验证可达性**，失败立即返回原因；后续消息与 GUI/web 同一份上下文） |
| `/chat new` | 解除接管，同时**强制开全新独立 IM 对话**（新 sessionId，旧会话保留不动） |
| `/帮助` 或 `/help` | 发回内置使用手册（微信查看；仓库根 `USAGE.md` 同内容） |
| `/compact` | 压缩会话上下文（原生 dsh-command-compact 命令） |
| `/goal`、`/feedback`、`/plan` | 标准 dsh 命令，开箱可用 |

## 微信消息支持类型

### 入站（用户发给 agent）

| 类型 | 处理方式 |
|------|----------|
| 文本 | 直接转发 |
| `/命令` | 优先 `commands.execute` 解析；未识别回普通文本 followup |
| 图片 | rc.8：`attachments.saveImages()` 入库 → **真 ImageBlock** 进消息（多模态直接看图）+ 落盘 `.im-attachments/` 双轨；命令也可携带图片（`EncodedImageAttachment`） |
| 语音 | 转文字文本（若有）→ 模型可读；无转写则保存为 WAV |
| 文件 | 下载 → 保存到 workspace + 路径注入（agent 可读） |
| 视频 | 下载 → 保存到 workspace + 路径注入 |
| 引用消息 | 前缀补全引用上下文（`[引用 xxx: ...]`） |

### 出站（agent 回复给用户）

| 类型 | 处理方式 |
|------|----------|
| 文本 | 默认；超长时按段落切多条 |
| 图片/视频 | 根据 `{buffer, fileName}` 扩展名自动路由 |
| 文件 | 直接发送 |
| URL | 直接发送（ilink bot 可渲染链接卡片） |
| 其他 | 超长转 `.txt` 文件附件 |

## 配置示例

```yaml
dsh-im-plugin:
  workspace:
    dir: ~/.dsh/mobile-workspace
    title: mobile
  channels:
    wechat:
      storageDir: ~/.wechatbot
      logLevel: info
      botAgent: dsh-im-plugin/0.1.0
      downloadMedia: true
  agent:
    preset: ""           # 空串 = 默认预设（香草")。
    provider: ""          # 空串 = 默认模型选择
    model: ""             # 空串 = 默认模型选择
    maxTokens: 0          # 0 = 不限制（取 dsh 默认）
  streaming:
    enabled: true
    flushChars: 240       # 首段达该字符数且有中文边界即先发
    flushIntervalMs: 1500 # 间隔该毫秒仍未到边界也强制发一次
  maxReplyLength: 4000    # 分段长度（超出则转文件）
  stripMarkdown: true
  typingIndicator: true
  inboundMedia: true
```

## 依赖说明

**注意**：本包 `node_modules/@deepseek-ai/` 不需要本地安装任何 dsh 包。所有 `@deepseek-ai/*` 都通过 tsconfig `paths` 映射到全局 dsh 安装目录进行类型检查，运行时由 profile 的 dsh-node_modules 提供。本地不要保留旧版本副本（曾因装到 v0.0.1-rc.1 陈旧版本导致类型混乱）。

## 扩展新通道

Prometheus 流程：实现 `src/types.ts` 中的 `ImChannel` 接口，然后在 `src/index.ts` 的 `apply()` 配置中注入即可。钉钉/QQ/飞书 只需：

1. 引用其 SDK（如 `@dingtalk/dingtalk-sdk`）
2. 以保持接口签名：`name`, `start()`, `stop()`, `onMessage()`, `send()`, `sendTyping?`
3. 在 `config.channels` 下新增对应字段即可零改动接入桥接核心。

## 常见排错

| 报错 | 原因 | 解决 |
|------|------|------|
| `PresetMountError ... loader entries failed to apply ... service "systemPrompt" has been registered` | 用户预设 yml 把 `dsh-system-prompt`（服务主包）当 section 注入器重复列条目 | preset 里不允许直接列 dsh-system-prompt 多次（service 在同一 scope 只能提供一个）——把内容并进 `persona.config.text` |
| `Property 'agents' does not exist on type 'Context'` | Context 类型解析混乱（有两份 cordis） | 别本地装 `@deepseek-ai/*`（已通过 tsconfig paths 映射到全局） |
| `The default preset "xxx" could not be discovered.` | 默认预设 id 未找到（settings/config.default 指向不存在预设） | 在 `~/.dsh/.agent-presets/` 创建对应 id 目录并完善 `agent.cordis.yml`，或改 config `agent.preset` 指向存在的预设 id |
| 微信登录成功后发消息无响应 | peer `dsh-llm` 版本不匹配 | 确保 profile 里 `@deepseek-ai/*` 全是 0.1.0-rc.6，与全局 dsh 一致 |
| `createAgent session_id "..." does not match session id "..."` | sessionId 声明错误 | 查看是否有残留 session files，清理后重试 |
| WeChat 消息类型异常 | SDK 版本过低 | 升级 `@wechatbot/wechatbot ≥ 2.2.0`，新版支持完整媒体 + 引用 |
| 预设提示词里的 `{{model}}`/`{{provider}}` 无值 | 未安装 model selection | `installModelSelection(agentCtx, { current: currentSelection })` |
| `{{cwd}}` 无值 | 未传递 `cwd` 或未关联 workspace | `meta.cwd = workspace.path`，并 `workspace.attachSession(sessionId)` |

## 设计与局限

- **preset 决定 agent 完整能力**：persona（香草🌿）、工具、提示词、模型路由。`?agent.preset` 可换 id；留空取 `~/.dsh/.agent-presets/` 默认（多预设时按名称排序取首个，或 settings.default 指定）。
- **接管已有对话**：`/chat bind` 允许微信号直接接管任意持久化会话（`agents.resume()`），与 web 端支持同一份上下文，解决「WeChat 消息不在 web 端显示」的缝合问题。
- **一次性整轮回发**：iLink 协议无编辑/追加端点，为免多段刷屏，回复在一轮完成后一次性发出。如果未来有 native 流式需求，需推动 iLink 协议拓展（当前不可用）。
- **一对一聊天**：当前设计为 bot 对私聊；群聊需要消息 routing 策略，暂不支持。
