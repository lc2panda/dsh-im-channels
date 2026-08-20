# dsh-im-plugin 优化设计（基于源码事实）

> 数据源：`~/.local/share/fnm/node-versions/v24.3.0/installation/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/*`（rc.7）与 `@wechatbot/wechatbot` v2.2.0 `dist/*.d.ts`。所有签名以源码为准，未凭文档杜撰。

## 需求1 — WeChat 通道使用默认 agent 预设

**问题**：当前 `agents.create` 的 `setup` 只调用 `installModelSelection`，**未挂载预设** ⇒ agent 无 persona/工具/提示词。`dsh-headless` 同样不挂预设（它是一次性一次性驱动）。

**真实 API**（`dsh-agent-presets/lib/types/index.d.ts`）：
- 服务名 `agentPresets`，`ctx.agentPresets: AgentPresets`。
- `mount(agentCtx, id?): Promise<AgentPreset>` — 把 agent 挂到预设组合，**必须在 `agents.create` 的 `setup(agentCtx)` 里调用**；rejection 回滚创建。`id` 传 `undefined` ⇒ 用 `defaultId`（默认预设）。
- 实现（`index.js` L954）：`mount` 内部仅做 scope 绑定（`bindScopeParent`），**不处理 model selection**，与 `installModelSelection` 独立可共存。
- 预设= `.agent-presets/<id>/agent.cordis.yml`（persona/工具/系统提示/插件组装）；`~/.dsh/.agent-presets/vanilla`（香草🌿）即用户预设。

**方案**：`setup` 中先 `await ctx.agentPresets.mount(agentCtx, config.agent.preset /* undefined=默认 */)` 再 `installModelSelection`。`inject` 增加 `agentPresets`。新增配置 `agent.preset?: string`（缺省默认预设）。

## 需求2 — 流式响应（减少等待）

**定论**：iLink 全部端点仅 `getconfig / getupdates / getuploadurl / msg/notifystart / msg/notifystop / sendmessage / sendtyping`（`dist/transport`、`dist/protocol`），**无编辑/撤回/流式端点**。微信消息发出即不可改。

**方案**：「增量分段送达」（非编辑式真流式）——订阅 `session/event` 的 `assistant/chunk` 的 `text-delta`，缓冲并按「完整语义块（空行/段落边界 + 长度阈值）」尽早发送，使前几段先行到达；全程保持 `sendTyping`。`turn/end` 发送剩余尾部。降低首段到达延迟。配置 `streaming: { enabled, flushChars, flushIntervalMs }`。

## 需求3 — iLink 全 API 完美匹配

真实 SDK 能力（`dist/message/types.d.ts`、`dist/core/client.d.ts`）与当前覆盖差距：

| 能力 | SDK | 现状 | 处理 |
|---|---|---|---|
| 发送文本 | `send(userId,{text})` | ✅ | 保留 |
| 发送图片/视频/文件/URL | `send(userId,{image|video|file|url,caption})` | 仅文件 | `ImSendContent` 增加 image/video/url；出站自动路由（`{buffer,fileName}` 按扩展） |
| 入站图片/文件/语音/视频 | `download(msg)`（image>file>video>voice）+ `resources.images/files/…` | 仅占位描述 | `adaptMessage` 下载媒体→dsh ContentBlock；语音用 `voice_item.text` 转写（缺失时保存 WAV） |
| 引用消息 | `msg.quotedMessage{title,text,type}` | ❌ | 前缀注入 user 消息：`[引用 xxx: ...]` |
| 语音转写 SILK→WAV | `download` format / `silkToWav` | 部分 | 用 SDK；SILK→WAV 需 silk-wasm（可选依赖） |
| markdown 剥离 | SDK 自带 `stripMarkdown`（`media/markdown`） | 我手写 | 改为调用 SDK 版本（保留本地 fallback） |
| 输入状态 | `sendTyping/stopTyping` | ✅ | 保留 |
| 中间件 | `use(middleware)` | ❌ | 预留 `rateLimitMiddleware` 等可选装配 |

**排版/渲染**：微信不渲染 markdown ⇒ 发前统一用 SDK `stripMarkdown`；超长回复按边界切多条而非一条巨型文件（企业微信平台更友好），>上限再转 `.txt` 文件。

## 需求4 — 快捷切换 workspace

**真实 API**（`dsh-workspace/lib/types/index.d.ts`）：
- `workspaceRegistry.list(): Workspace[]`、`create(path,title?)`、`resolveByPath(path)`、`get(id)`。
- `Workspace{ id, path, title, sessionIds, attachSession, detachSession, insertSessionBefore, setTitle, status }`。
- workspace 按 **canonical cwd** 聚合 session；`create()` 对已存在路径返回既有实体。

**方案**：注册 `/workspace` 与 `/op`（用/op 简洁）两个 dsh 命令（GUI 同样受益）：
- `/workspace` 列出全部 workspace（编号 + 标题 + cwd + 会话数 + 当前激活✓）。
- `/workspace use <序号|标题|路径前缀>` 将当前用户激活 workspace 切到目标；后续消息进入该 workspace 的会话。
- `/workspace add <路径> [标题]` 注册新 workspace。

激活态=持久化的「每用户当前 cwd」选择；切换改变下一条消息的 session 路由（不重建 agent 上下文，符合 session cwd 不可变语义——见需求5）。默认激活 mobile/主 cwd。

**现状配置**：默认 workspace 目录 `~/.dsh/mobile-workspace`（cwd 须指向此才能归组）。

## 需求5 — 多任务空间并发：消息路由与并发

**核心模型**：`sessionId = SessionId(channel:userId:workspaceId)` 每 (通道, 用户, workspace) 一条 session；每 workspace 独立 agent，上下文互不污染；多 workspace 可各自独立跑任务（dsh agent 天然并发）。

**路由状态**：`activeWorkspace: Map<channel:userId, { workdir, workspaceKey }>`。入站消息按「当前激活 workspace」→ 派生 `sessionId` → 找/建 agent（含预设+模型+cwd+attachSession）→ `followup`。

**回复路由**：`targetBySession: Map<session.id, { userId, channel, workspaceTitle? }>` — `session/event` 回路由。多 agent 并行时每路独立聚合缓冲 `buffers[session.id]`。

**关键不变式**：session 的 `cwd` 一旦创建固定；切换 workspace ≠ 修改旧 session 的 cwd，而是路由到该 workspace 的专属 session（首次为其建 agent，`meta.cwd=workspace.path`，`attachSession` 归组）。

**竞态控制**：同一 session 的连续消息入站串行（`agent.followup` 队列由 loop 处理）；`ensureAgent` 单飞（single-flight）防重复建 agent（参考 `standing` 单飞模式）。

## 需求6 — 无缝兼容 dsh 全部命令

**真实 API**（`dsh-commands/lib/types/index.d.ts`）：
- 服务 `commands`，`ctx.commands: CommandRuntime`。
- `execute(agent, line, signal): Promise<CommandExecution | undefined>` — 执行斜杠命令、**不发给模型**；非已知命令返回 `undefined`。
- `parseCommand(line)`、`find(agent,name)`、`list(agent)`、`register(def)`。`CommandResult = {kind:'success',text?}|{kind:'error',text}`。生命周期事件 `command/run`/`command/done`。
- 现有命令：`/compact`(command-compact)、`/feedback`、`/goal`、`/plan`、permissions 等（示意：`ctx.commands.register({name,description,handler})`）。

**方案**：桥接入站先探测 `parseCommand`——
1. 命中则以 `AbortController` 调 `execute(agent, line, signal)`，把 `result.text` 回送；同时让命令产生的 `session/event`（turn）照常路由。
2. 未命中按普通文本 `followup`。
3. 自带命令（我注册）：`/workspace`、`/op`、`/new`（开新会话/重置上下文→新 sessionId 后缀）、`/status`。
4. 稳定的 `/` 命令补全：`/help` 由 `find/list` 自动生成。

## 不变式与红线
- session 的 cwd/预设创建即定，切换通过换 session 实现。
- 一切可调参数入 Config（`agent.preset`/`streaming.*`/`workspace.dir` 等）。
- 会话未分组根因：`meta.cwd ≠ workspace.path` 或未 `attachSession`；创建流程须同时满足 ①绝对 cwd ②attachSession ③installModelSelection ④mount preset。
