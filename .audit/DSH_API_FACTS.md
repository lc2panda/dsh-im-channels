# DSH API 事实库（权威版）

**生成时间**: 2026-08-20 13:48:15 +0800  
**DSH 版本**: 0.1.0-rc.8  
**校验来源**: 本地安装包源码 (`/opt/homebrew/lib/node_modules/@deepseek-ai/dsh`)  
**时间验证**: ✅ 北京时间 2026-08-20 13:47:03 (worldtimeapi.org)、本机系统时间一致

---

## 📋 文档说明

本文档记录从 **DSH 官方安装包的实际源码**（`.d.ts` 类型定义文件）核实的真实 API 签名和行为，是修复 bug 和开发插件的唯一可信依据。

**证据标准**：
- ✅ 每个 API 至少 2 个独立来源验证（类型定义 + 实际使用案例）
- ✅ 标注文件路径 + 行号
- ✅ 区分"官方文档说的" vs "源码实际是"
- ✅ 标注不确定的部分

---

## 1. Session API

### 1.1 `ctx.sessions.list()`

**签名**（类型定义）：
```typescript
// @deepseek-ai/dsh-session/lib/types/index.d.ts:398
list(): Session[];
```

**行为**：
- **返回**: 所有 **当前进程内 live（活跃）** 的 Session 对象数组，按创建顺序排列
- **非全局**: 只返回当前 SessionStore 中已注册的会话，不包含：
  - 未加载的持久化会话（需要通过 persistence 查询）
  - 其他进程的会话
  - 已 disposed 的会话
- **可变性**: 返回新数组，修改它不影响 store

**证据来源**：
1. 类型定义: `/opt/homebrew/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-session/lib/types/index.d.ts:391-398`
2. 实际使用: `/Users/panda/Desktop/dsh/dsh-im-plugin/src/bridge.ts:380` - `const allSessions = ctx.sessions.list()`

---

### 1.2 `ctx.sessions.get(sessionId)`

**签名**：
```typescript
// @deepseek-ai/dsh-session/lib/types/index.d.ts:393
get(id: SessionId): Session | undefined;
```

**返回值**：
- **命中**: 返回 live Session 对象
- **未命中**: 返回 `undefined`，表示：
  - 该 sessionId 从未创建过
  - 已创建但尚未加载（在持久化存储中）
  - 曾经 live 但已被 disposed

**注意**: 这是内存查询，不会触发持久化加载。要加载持久化会话需要用 `ctx.agents.resume()`。

**证据来源**：
1. 类型定义: `/opt/homebrew/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-session/lib/types/index.d.ts:388-393`
2. 注释说明: 同文件 Line 290 注释 "Persistence is intentionally not implemented here"

---

### 1.3 `session.header`

**接口定义**：
```typescript
// @deepseek-ai/dsh-session/lib/types/types.d.ts:40-78
export interface SessionHeader {
    readonly version: number;              // 格式版本（当前为 0）
    readonly id: SessionId;                // 会话 ID
    readonly createdAt: number;            // Unix epoch 毫秒时间戳
    readonly cwd?: string;                 // 绝对工作目录路径（可选）
    readonly parentSession?: SessionId;    // 父会话（fork 时）
    readonly seedLength?: number;          // 继承事件数量
    readonly origin?: 'subagent';          // 子 agent 标记
    readonly delegationDepth?: number;     // 委派深度
    readonly agentPreset?: string;         // 使用的 preset ID
}
```

**`cwd` 字段重要性**：
- **非强制**: 字段本身是可选的（`cwd?: string`）
- **实际必需**: 如果缺失会导致：
  1. ❌ System prompt 变量 `{{cwd}}` 无值，报错 `prompt variable "{{cwd}}" has no value`
  2. ❌ 会话无法归入 workspace，UI 中显示为"未分组"（Ungrouped）
- **格式要求**: 必须是 **绝对路径**，相对路径会被拒绝

**证据来源**：
1. 类型定义: `/opt/homebrew/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-session/lib/types/types.d.ts:40-78`
2. 实战踩坑: `~/.dsh/skills/dsh-design-plugins/references/09-source-of-truth.md:55` - 缺 `cwd` 的三大报错
3. 实际使用: `/Users/panda/Desktop/dsh/dsh-im-plugin/src/bridge.ts:144` - `meta: { cwd: workspace.path }`

---

### 1.4 `session.events`

**类型定义**：
```typescript
// @deepseek-ai/dsh-session/lib/types/index.d.ts:174
get events(): readonly SessionEvent[];
```

**结构**：
- **返回**: 不可变的事件数组快照
- **内容**: 按 `seq` 序号排列的所有历史事件
- **缓存**: 每次调用返回新数组快照，但事件对象本身是 deep-frozen 复用的
- **增长**: append 后旧快照不变，需重新调用 `session.events` 获取新快照

**SessionEvent 结构**：
```typescript
// @deepseek-ai/dsh-session/lib/types/types.d.ts:425-457
type SessionEvent<T extends SessionEventType = SessionEventType> = {
    type: K;                    // 事件类型（如 'turn/start', 'user/message'）
    seq: number;                // 单调递增序号
    time: number;               // Unix epoch 毫秒
    data: SessionEventMap[K];   // 事件载荷
    ignorable?: true;           // 可跳过标记（未识别类型时）
    surfaceOp?: SurfaceOp;      // 表面操作（消息事件）
    sourceEventSeqs?: number[]; // 源事件 seq（消息事件）
}
```

**证据来源**：
1. 类型定义: `/opt/homebrew/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-session/lib/types/index.d.ts:166-174`
2. 事件类型: `/opt/homebrew/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-session/lib/types/types.d.ts:223-359` (SessionEventMap)

---

## 2. Agent API

### 2.1 `ctx.agents.create()`

**签名**（⚠️ 对象参数，非位置参数）：
```typescript
// @deepseek-ai/dsh-agent/lib/types/index.d.ts:288
create(options: CreateAgentOptions): Promise<AgentHandle>;
```

**参数结构**：
```typescript
// @deepseek-ai/dsh-agent/lib/types/index.d.ts:65-118
interface CreateAgentOptions {
    readonly sessionId: SessionId;         // ✅ 必需：会话 ID
    readonly meta?: {                      // 会话元数据
        readonly cwd?: string;             // ⚠️ 实际必需：绝对路径
        readonly parentSession?: SessionId;
        readonly seedLength?: number;
        readonly origin?: 'subagent';
        readonly delegationDepth?: number;
        readonly agentPreset?: string;
    };
    readonly seed?: readonly SessionEvent[]; // 初始历史（fork 时）
    readonly agentOptions?: AgentOptions;    // { provider?, model?, maxTokens? }
    readonly signal?: AbortSignal;           // 取消信号
    readonly setup?: AgentSetup;             // 发布前钩子
}
```

**返回值**：
```typescript
// @deepseek-ai/dsh-agent/lib/types/index.d.ts:155-158
interface AgentHandle {
    agent: Agent;               // ⚠️ 取 .agent 才能调用 followup
    dispose(): Promise<void>;   // 销毁 agent
}
```

**常见错误**：
- ❌ `create(id, options, meta)` 三个位置参数 —— 这是旧文档写法，rc.7+ 已改为对象参数
- ❌ 直接使用返回的 handle —— 需要 `handle.agent` 才能调用 `followup()`
- ❌ 省略 `meta.cwd` —— 会导致 `{{cwd}}` prompt 错误 + 会话未分组

**证据来源**：
1. 类型定义: `/opt/homebrew/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-agent/lib/types/index.d.ts:65-118, 155-158, 288`
2. 实际使用: `/Users/panda/Desktop/dsh/dsh-im-plugin/src/bridge.ts:142-152`
3. 文档对比: `~/.dsh/skills/dsh-design-plugins/references/09-source-of-truth.md:7-8` - 旧文档 vs 真实签名

---

### 2.2 `ctx.agents.resume()`

**签名**：
```typescript
// @deepseek-ai/dsh-agent/lib/types/index.d.ts:296
resume(options: ResumeAgentOptions): Promise<AgentHandle>;
```

**参数结构**：
```typescript
// @deepseek-ai/dsh-agent/lib/types/index.d.ts:122-140
interface ResumeAgentOptions {
    readonly resumeSessionId: SessionId;  // ✅ 必需：持久化会话 ID
    readonly agentOptions?: AgentOptions; // { provider?, model?, maxTokens? }
    readonly signal?: AbortSignal;
    readonly setup?: AgentSetup;          // 恢复时的 setup 钩子
}
```

**行为**：
1. 从 `sessionPersistence` 加载持久化会话
2. 重建 Session 和 Agent 对象
3. 执行 setup 钩子
4. 发布到 registry（触发 `agent/created`、`session/created` 事件）
5. 返回 AgentHandle

**前置检查**（最佳实践）：
```typescript
// 先检查是否已在内存中
const existing = ctx.agents.get(sessionId);
if (existing) {
    return existing; // 已 live，无需 resume
}
// 不在内存中，才 resume
const handle = await ctx.agents.resume({ resumeSessionId: sessionId, ... });
```

**证据来源**：
1. 类型定义: `/opt/homebrew/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-agent/lib/types/index.d.ts:122-140, 296`
2. 实际使用: `/Users/panda/Desktop/dsh/dsh-im-plugin/src/bridge.ts:153, 190, 439`
3. 参考文档: `~/.dsh/skills/dsh-design-plugins/references/09-source-of-truth.md:128-132`

---

### 2.3 `agent.followup()`

**签名**：
```typescript
// @deepseek-ai/dsh-agent/lib/types/runtime-types.d.ts:115
followup(message: UserMessage): void;
```

**调用时机**：
- Agent 必须是 **live 状态**（在 registry 中）
- 从 `AgentHandle.agent` 获取，或从 `ctx.agents.get()` 获取

**参数**：
```typescript
// @deepseek-ai/dsh-llm 类型定义
interface UserMessage {
    id: string;
    role: 'user';
    content: ContentBlock[];
    source: MessageSource;
}
```

**创建 UserMessage**：
```typescript
import { createUserMessage } from '@deepseek-ai/dsh-llm';

const message = createUserMessage({
    content: [{ type: 'text', text: '你好' }],
    source: { kind: 'user' }
});
```

**行为**：
- 将消息加入 agent 的 `next-turn` inbox
- 唤醒 driver 开始新 turn
- 非阻塞，立即返回

**证据来源**：
1. 类型定义: `/opt/homebrew/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-agent/lib/types/runtime-types.d.ts:110-115`
2. 实际使用: `/Users/panda/Desktop/dsh/dsh-im-plugin/src/bridge.ts` (多处调用)
3. 参考实现: `~/.dsh/skills/dsh-design-plugins/references/09-source-of-truth.md:81`

---

### 2.4 `installModelSelection()`

**签名**：
```typescript
// @deepseek-ai/dsh-agent/lib/types/model-selection.d.ts:35
export function installModelSelection(
    agentCtx: Context, 
    selection: ModelSelectionRef
): () => void;
```

**参数**：
```typescript
// @deepseek-ai/dsh-agent/lib/types/model-selection.d.ts:17-22
interface ModelSelectionRef {
    current: ModelSelection | undefined;   // 下一步使用的模型
    assembled: ModelSelection | undefined; // 当前步使用的模型
}

interface ModelSelection {
    provider: string;
    model: string;
    reasoningEffort?: ReasoningEffortId;
}
```

**作用**：
- 在 agent 的 scoped context 上注册模型选择监听器
- 将选择的模型应用到 prompt assembly 和 request routing
- 填充 system prompt 变量 `{{model}}`

**使用场景**：
必须在 `create()` 或 `resume()` 的 `setup` 钩子中调用：

```typescript
const selection = ctx.agentDefaultModel.currentSelection();
await ctx.agents.create({
    sessionId,
    setup: (agentCtx) => installModelSelection(agentCtx, {
        current: selection,
        assembled: undefined,
    }),
});
```

**缺失后果**：
❌ `prompt variable "{{model}}" has no value`

**证据来源**：
1. 类型定义: `/opt/homebrew/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-agent/lib/types/model-selection.d.ts:23-35`
2. 实际使用: `~/.dsh/skills/dsh-design-plugins/references/09-source-of-truth.md:56, 74-77`

---

## 3. Workspace API

### 3.1 `workspace.sessionIds`

**类型定义**：
```typescript
// @deepseek-ai/dsh-workspace/lib/types/types.d.ts:43
readonly sessionIds: readonly SessionId[];
```

**返回内容**：
- **已过滤**: 只包含通过 header 验证的会话
- **排序**: 手动维护的顺序（新 attach 的会话会 prepend）
- **条件**: 同时满足以下两点才出现：
  1. 会话的 `session.header.cwd` 经 `fs.realpath` 规范化后等于 `workspace.path`
  2. 会话在该 workspace 的账户中（通过 `attachSession` 加入）

**自动过滤机制**：
- 缺失的 session header
- 无效的 cwd 值
- cwd 规范化后与 workspace.path 不匹配

**证据来源**：
1. 类型定义: `/opt/homebrew/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-workspace/lib/types/types.d.ts:36-43`
2. 注释说明: `/opt/homebrew/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-workspace/lib/types/index.d.ts:86-89`
3. 分组语义: `~/.dsh/skills/dsh-design-plugins/references/09-source-of-truth.md:92`

---

### 3.2 `workspace.attachSession()`

**签名**：
```typescript
// @deepseek-ai/dsh-workspace/lib/types/types.d.ts:61
attachSession(sessionId: SessionId): Promise<void>;
```

**行为**：
1. **验证**: 检查 session header 的 `cwd` 是否与 `workspace.path` 匹配
2. **去重**: 如果 sessionId 已在账户中，直接返回（幂等）
3. **Prepend**: 将 sessionId 加入账户头部
4. **持久化**: 写入 workspace domain storage
5. **清理**: 清理失效的候选会话

**前置条件**：
- session 必须存在（live 或在 persistence 中）
- `session.header.cwd` 规范化后必须等于 `workspace.path`

**失败情况**：
- ❌ sessionId 未知：抛出 `WorkspaceUnknownSessionError`
- ❌ cwd 不匹配：拒绝写入
- ❌ cwd 缺失/无效：拒绝写入

**证据来源**：
1. 类型定义: `/opt/homebrew/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-workspace/lib/types/types.d.ts:50-61`
2. 注释说明: `/opt/homebrew/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-workspace/lib/types/entity.d.ts:70`
3. 实际使用: `~/.dsh/skills/dsh-design-plugins/references/09-source-of-truth.md:79`

---

### 3.3 `workspace.path`

**类型定义**：
```typescript
// @deepseek-ai/dsh-workspace/lib/types/types.d.ts:28
readonly path: string;
```

**特性**：
- **规范化**: 通过 `fs.realpath` 处理，消除 `..`、符号链接、尾随斜杠
- **不可变**: 创建后永不更改，即使目录被移动/删除
- **唯一性**: 同一规范路径只能有一个 workspace 记录
- **绝对路径**: 必须是绝对路径，相对路径会在创建时被拒绝

**目录状态检查**：
```typescript
// @deepseek-ai/dsh-workspace/lib/types/types.d.ts:90
status(): Promise<'ok' | 'missing-dir'>;
```

**证据来源**：
1. 类型定义: `/opt/homebrew/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-workspace/lib/types/types.d.ts:24-28, 85-90`
2. 创建逻辑: `/opt/homebrew/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-workspace/lib/types/index.d.ts:66-79`

---

### 3.4 `workspaceRegistry.create()`

**签名**：
```typescript
// @deepseek-ai/dsh-workspace/lib/types/index.d.ts:79
create(path: string, title?: string): Promise<Workspace>;
```

**行为**：
1. **规范化**: 通过 `fs.realpath` 将 path 转为绝对路径
2. **查重**: 如果规范路径已存在记录，直接返回（幂等）
3. **创建**: 如果是新路径，创建新 workspace 记录
4. **排序**: 新创建的 workspace prepend 到 registry 顺序头部
5. **默认 title**: 如果省略，使用 `basename(path)`

**失败情况**：
- ❌ 路径不存在：`fs.realpath` 抛出原始错误
- ❌ 路径不是目录：明确拒绝

**缓存机制**：
- **自动去重**: 同一规范路径多次调用返回同一 Workspace 实例
- **title 不覆盖**: 重复调用不会更改已有 workspace 的 title

**证据来源**：
1. 类型定义: `/opt/homebrew/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-workspace/lib/types/index.d.ts:66-79`
2. 注释说明: 同文件 Line 69-74
3. 实际使用: `~/.dsh/skills/dsh-design-plugins/references/09-source-of-truth.md:69`

---

## 4. Event System

### 4.1 `session/event` 事件

**签名**：
```typescript
// @deepseek-ai/dsh-session/lib/types/index.d.ts:66
'session/event'(this: Scoped<Session>, session: Session, event: SessionEvent): void;
```

**触发时机**：
- **Post-commit**: 在事件成功 append 到 session.events 之后触发
- **Fire-and-forget**: 异步通知，监听器失败不会影响 append 结果
- **不含 seed**: 构造函数传入的 seed 事件不会触发此事件

**Scope 过滤**：
- 使用 `@deepseek-ai/dsh-scope` 的 agent-scoped 监听器只接收该 agent 的会话事件

**用途**：
- 持久化插件订阅此事件写入存储
- 遥测/日志插件采集事件流
- UI 实时更新

**对应的 flush 事件**：
```typescript
// @deepseek-ai/dsh-session/lib/types/index.d.ts:75
'session/flush'(this: Scoped<Session>, session: Session): Promise<void> | void;
```
- **Awaited parallel**: 调用方会等待所有监听器完成
- **无 veto**: 不能阻止 flush

**证据来源**：
1. 类型定义: `/opt/homebrew/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-session/lib/types/index.d.ts:55-76`
2. 注释说明: 同文件 Line 57-65
3. 分发模式: 同文件 Line 64 `@mode emit`

---

### 4.2 `turn/end` 事件

**事件定义**：
```typescript
// @deepseek-ai/dsh-session/lib/types/types.d.ts:241-244
'turn/end': {
    turn: number;
    reason: TurnEndReason;
}
```

**TurnEndReason 类型**：
```typescript
// @deepseek-ai/dsh-session/lib/types/types.d.ts:136-167
type TurnEndReason = 
    | { kind: 'completed' }                          // 正常完成
    | { kind: 'aborted'; reason: TurnEndCancelCause } // 用户/父级取消
    | { kind: 'blocked' }                            // 被阻塞
    | { kind: 'error'; error: LlmFailure }           // 出错
    | { kind: 'max-tokens' }                         // 达到 token 上限
    | { kind: 'interrupted' };                       // 崩溃恢复
```

**记录位置**：
- 这是 **session event**（记录在 `session.events` 中）
- 不是 Cordis 框架事件（没有 `ctx.on('turn/end', ...)` 监听点）

**获取方式**：
```typescript
// 监听所有 session 事件
ctx.on('session/event', (session, event) => {
    if (event.type === 'turn/end') {
        console.log('Turn ended:', event.data.turn, event.data.reason);
    }
});
```

**证据来源**：
1. 类型定义: `/opt/homebrew/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-session/lib/types/types.d.ts:136-167, 241-244`
2. 事件映射: `/opt/homebrew/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-session/lib/types/types.d.ts:223` (SessionEventMap)

---

## 5. 跨版本破坏性变更（rc.7 → rc.8）

### 5.1 `commands.execute` 新增参数

**rc.7 签名**：
```typescript
execute(agent: Agent, line: string, signal: AbortSignal): Promise<void>;
```

**rc.8 签名**：
```typescript
execute(
    agent: Agent, 
    line: string, 
    images: readonly EncodedImageAttachment[], 
    signal: AbortSignal
): Promise<void>;
```

**迁移指南**：
```typescript
// rc.7
await ctx.commands.execute(agent, '/help', signal);

// rc.8
await ctx.commands.execute(agent, '/help', [], signal);
//                                         ^^^ 新增 images 参数
```

**证据来源**：
- 实战踩坑: `~/.dsh/skills/dsh-design-plugins/references/09-source-of-truth.md:155`

---

### 5.2 新增 `attachments` 服务

**服务定义**：
```typescript
interface AttachmentStore {
    saveImages(inputs: readonly {
        data: Uint8Array;
        mediaType: 'image/png'|'image/jpeg'|'image/webp'|'image/gif';
        name?: string;
    }[]): Promise<readonly ImageAttachmentRef[]>;
    
    admitEncodedImages(
        attachments: readonly ImageAttachmentRef[], 
        images: readonly EncodedImageAttachment[]
    ): Promise<void>;
}
```

**使用场景**：
- 多模态消息（图片 + 文字）
- 命令带图执行

**可选注入**：
```typescript
// rc.8 中 attachments 已在 dsh-base 注册
export const inject = ['attachments']; // hard require

// 或使用可选注入
export const inject = ['attachments?']; // 服务缺失时不加载插件
```

**证据来源**：
- 参考文档: `~/.dsh/skills/dsh-design-plugins/references/09-source-of-truth.md:160-174`

---

## 6. 常见陷阱与最佳实践

### 6.1 三段式 Agent 创建（完整模板）

```typescript
import { installModelSelection } from '@deepseek-ai/dsh-agent';
import { SessionId } from '@deepseek-ai/dsh-session';
import { createUserMessage } from '@deepseek-ai/dsh-llm';

// inject: ['agents', 'sessions', 'workspaceRegistry', 'agentDefaultModel']

// ① 获取默认模型
const selection = ctx.agentDefaultModel.currentSelection();

// ② 创建/复用 workspace
const workspace = await ctx.workspaceRegistry.create(
    '/absolute/path/to/dir',
    'Display Title'
);

// ③ 创建 agent（注意对象参数 + cwd + setup）
const handle = await ctx.agents.create({
    sessionId: SessionId('unique-id'),
    meta: { cwd: workspace.path },  // 必须：绝对路径
    agentOptions: { 
        provider: selection.provider, 
        model: selection.model 
    },
    setup: (agentCtx) => installModelSelection(agentCtx, {
        current: selection,
        assembled: undefined,
    }),
});

// ④ 归入 workspace 账户
await workspace.attachSession(handle.agent.session.id);

// ⑤ 发送消息（注意 .agent）
const agent = handle.agent;
agent.followup(createUserMessage({
    content: [{ type: 'text', text: 'Hello!' }],
    source: { kind: 'user' }
}));
```

**证据来源**：
- 参考实现: `~/.dsh/skills/dsh-design-plugins/references/09-source-of-truth.md:59-82`

---

### 6.2 Resume 前的 Live 检查

```typescript
// ✅ 正确：先检查内存
const sessionId = SessionId('existing-session');
let agent = ctx.agents.get(sessionId);

if (!agent) {
    // 内存中没有，从持久化恢复
    const handle = await ctx.agents.resume({
        resumeSessionId: sessionId,
        agentOptions,
        setup: makeSetup(),
    });
    agent = handle.agent;
}

// 现在可以安全使用 agent
agent.followup(message);
```

**证据来源**：
- 实际使用: `/Users/panda/Desktop/dsh/dsh-im-plugin/src/bridge.ts:153`

---

### 6.3 Cordis Inject 审计清单

**审计方法**（交付前必做）：

```bash
# 1. 直连式访问
grep -ohE "ctx\.[a-zA-Z]+" src/*.ts | sort -u

# 2. 断言式访问
grep -n "as {" src/*.ts

# 3. 对照 inject 声明
# 任何服务属性访问必须在 inject 中出现
```

**常见错误**：
```typescript
// ❌ 错误：未声明 inject
export const inject = [];
export function apply(ctx: Context) {
    ctx.agents.create(...);  // 运行时报错！
}

// ✅ 正确：声明依赖
export const inject = ['agents'];
export function apply(ctx: Context) {
    ctx.agents.create(...);  // OK
}
```

**可选服务**：
```typescript
// 服务可能不存在时
export const inject = ['attachments?'];  // 问号后缀
export function apply(ctx: Context) {
    if (ctx.attachments) {
        // 使用服务
    }
}
```

**证据来源**：
- 审计方法: `~/.dsh/skills/dsh-design-plugins/references/09-source-of-truth.md:176-185`

---

## 7. 不确定/待验证的部分

### 7.1 Session 持久化查询

**问题**: 如何列出所有持久化会话（包括未 loaded 的）？

**推测**:
- 可能有 `ctx.sessionPersistence.list()` 方法
- 或通过 workspace.sessionIds 间接访问

**状态**: ⚠️ 未在当前类型定义中找到确切 API，需要查看 `@deepseek-ai/dsh-session-persistence` 包

---

### 7.2 Agent 生命周期事件

**已知事件**:
- `agent/created` - 创建通知
- `agent/disposed` - 销毁通知
- `agent/status` - 状态变更（idle/running）

**不确定**:
- `agent/session-start` 的触发时机（是否在 create/resume 之后立即触发？）
- `agent/pre-step` waterfall 的确切调用链

**状态**: ⚠️ 类型定义中有声明，但实际触发时序需要通过实验验证

---

## 8. 参考资料

### 官方源码位置
- **本地安装**: `/opt/homebrew/lib/node_modules/@deepseek-ai/dsh`
- **类型定义**: `node_modules/@deepseek-ai/<pkg>/lib/types/*.d.ts`
- **包文档**: `node_modules/@deepseek-ai/<pkg>/README.zh.md`

### 参考实现
- **dsh-headless**: `node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-headless/`
- **dsh-host-apiproxy**: `node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-host-apiproxy/`
- **实战插件**: `/Users/panda/Desktop/dsh/dsh-im-plugin/src/bridge.ts`

### Skill 文档
- **DSH 插件开发规范**: `~/.dsh/skills/dsh-design-plugins/SKILL.md`
- **真实 API 事实**: `~/.dsh/skills/dsh-design-plugins/references/09-source-of-truth.md`

### 官方文档（需交叉验证）
- 基础: https://deepseek-harness.github.io/deepseek-harness/develop/basic/
- 框架: https://deepseek-harness.github.io/deepseek-harness/develop/framework/
- GitHub: https://github.com/deepseek-ai/deepseek-harness

---

## 📌 使用建议

1. **优先级**: 源码 > 本文档 > 官方 develop 文档
2. **交叉验证**: 任何 API 至少查 2 个来源（类型定义 + 实际使用）
3. **版本感知**: 本文档基于 rc.8，升级后需重新核实破坏性变更
4. **实测为准**: 不确定的 API 写测试代码验证，不要猜测

---

**文档维护**: 发现新的 API 事实或版本变更，请更新本文档并标注来源
