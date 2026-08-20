# 技术侦察报告 Beta - Workspace 会话列表完全错乱

**侦察员**：Beta  
**侦察时间**：2026-08-20 13:48:47 +08:00  
**任务目标**：定位问题 2 的根本原因  
**严重程度**：🔴 高危（核心功能错误且修复后更严重）  

---

## 🎯 问题重述

### 现象描述
- **当前 workspace**：mobile (`/Users/panda/.dsh/mobile-workspace`)
- **预期行为**：`/chat` 命令显示 mobile workspace 的会话列表
- **实际行为**：`/chat` 显示 mobile + pandacc 混合会话（完全错乱）

### 修复尝试历史
1. **初始实现**：依赖 `workspace.sessionIds`
   - 结果：显示错误的 workspace 会话（pandacc 会话出现在 mobile 中）
   
2. **第一次修复**（已部署）：改为根据 `session.header.cwd` 过滤
   ```typescript
   const allSessions = ctx.sessions.list()
   const matchingSessions = allSessions.filter(s => 
     s.header.cwd === ws.path
   )
   ```
   - 结果：**反而更乱**，同时出现多个 workspace 的会话

---

## 🔍 技术调查结果

### 1. DSH Workspace 架构分析

#### 1.1 Workspace 路径规范化机制
根据 DSH 源码 (`@deepseek-ai/dsh-workspace/lib/types/types.d.ts:24-27`)：

```typescript
/**
 * Canonical directory path: the `fs.realpath` of the path given at create
 * time (trailing slashes, `..`, and symlinks all resolved). Never rewritten
 * afterwards, even when the directory disappears (see {@link status}).
 */
readonly path: string;
```

**关键事实**：
- `workspace.path` 是通过 `fs.realpath` 规范化的绝对路径
- 创建时规范化，之后永不改写
- 软链接、`..`、尾斜杠全部被解析

#### 1.2 Session 归属判定机制
根据 DSH 源码 (`@deepseek-ai/dsh-workspace/lib/types/types.d.ts:16-18`)：

```typescript
/**
 * One workspace: a stable id over an existing directory, a display title, and
 * an ordered candidate account of sessions. Membership requires both an id in
 * that account and a session header whose canonical cwd equals the workspace
 * path.
 */
```

**关键事实**：
- 会话归属需要两个条件：
  1. id 在 workspace 的候选账户中
  2. session header 的 canonical cwd 等于 workspace path
- **两者都必须满足**

#### 1.3 SessionIds 投影机制
根据 DSH 源码 (`@deepseek-ai/dsh-workspace/lib/types/types.d.ts:35-43`)：

```typescript
/**
 * Header-validated sessions in manually owned order: a new session is
 * prepended at attach, explicit reordering goes through
 * `insertSessionBefore`, and activity never reorders. The durable candidate
 * account is filtered synchronously: missing headers, invalid cwd values,
 * and canonical cwd mismatches are never returned. A subsequent workspace
 * mutation prunes those filtered candidates durably.
 */
readonly sessionIds: readonly SessionId[];
```

**关键事实**：
- `workspace.sessionIds` 是同步过滤后的结果
- 会自动剔除 cwd 不匹配的会话
- 理论上应该是可靠的

---

### 2. IM 插件实现分析

#### 2.1 会话创建流程 (`src/bridge.ts:136-148`)
```typescript
const workspace = await ensureWorkspaceByDir(dir, config.workspace?.title ?? 'mobile')
const presetId = config.agent?.preset || undefined
const agentOptions = buildAgentOptions()

const tryCreate = async (sid: ReturnType<typeof SessionId>) => {
  const handle = await ctx.agents.create({
    sessionId: sid,
    meta: { cwd: workspace.path },  // ← 关键：使用 workspace.path
    agentOptions,
    setup: makeSetup(presetId),
  })
  await workspace.attachSession(sid)
  return handle.agent
}
```

**发现**：
- 创建会话时明确设置 `meta: { cwd: workspace.path }`
- `workspace.path` 是规范化后的路径
- 同时调用 `workspace.attachSession(sid)` 关联会话

#### 2.2 Workspace 缓存机制 (`src/bridge.ts:75-95`)
```typescript
const workspaceCache = new Map<string, Promise<import('@deepseek-ai/dsh-workspace').Workspace>>()

function ensureWorkspaceByDir(dir: string, title: string): Promise<...> {
  let p = workspaceCache.get(dir)
  if (!p) {
    p = (async () => {
      await mkdir(dir, { recursive: true })
      return ctx.workspaceRegistry.create(dir, title)
    })()
    workspaceCache.set(dir, p)
  }
  return p
}
```

**发现**：
- 使用 Map 缓存 workspace 实例
- **缓存键是原始 dir，不是规范化后的路径**
- 可能导致同一个物理目录有多个 workspace 实例

#### 2.3 Active Workspace 管理 (`src/bridge.ts:97-99`)
```typescript
function activeDirOf(channel: string, userId: string): string {
  return activeWorkspace.get(ukeyOf(channel, userId)) ?? defaultWorkspaceDir()
}
```

**发现**：
- `activeWorkspace` 存储的是原始 dir 路径字符串
- 返回给 `ensureWorkspaceByDir` 的是字符串，不是规范化路径

#### 2.4 ListChats 过滤逻辑（当前实现）
```typescript
const dir = activeDirOf(channel.name, userId)  // 获取原始 dir
const ws = await ensureWorkspaceByDir(dir, config.workspace?.title ?? 'mobile')

const allSessions = ctx.sessions.list()  // 获取所有内存会话
const matchingSessions = allSessions.filter(s => {
  const sessionCwd = (s.header as { cwd?: string }).cwd
  return sessionCwd === ws.path  // 精确字符串匹配
})
```

---

### 3. 根本原因定位

#### 3.1 核心问题：Workspace 缓存键不一致

**问题链**：
1. `ensureWorkspaceByDir` 使用原始 `dir` 作为缓存键
2. 但 `ctx.workspaceRegistry.create(dir, title)` 内部会规范化路径
3. 不同的 `dir` 字符串可能指向同一个物理目录

**实际场景**：
```typescript
// 场景 A：用户通过 /workspace mobile 切换
activeWorkspace.set(key, '/Users/panda/.dsh/mobile-workspace')
ensureWorkspaceByDir('/Users/panda/.dsh/mobile-workspace', 'mobile')
// ↓ workspaceCache.get('/Users/panda/.dsh/mobile-workspace')
// ↓ 缓存未命中，创建新的 workspace 实例

// 场景 B：defaultWorkspaceDir() 返回展开后的路径
const dir = config.workspace?.dir || '~/.dsh/mobile-workspace'
const expanded = dir.startsWith('~') ? join(homedir(), dir.slice(1)) : dir
// expanded = '/Users/panda/.dsh/mobile-workspace'
ensureWorkspaceByDir(expanded, 'mobile')
// ↓ workspaceCache.get('/Users/panda/.dsh/mobile-workspace')
// ↓ 缓存命中！返回同一个实例

// 场景 C：但如果配置写的是绝对路径
config.workspace.dir = '/Users/panda/.dsh/mobile-workspace/'  // 注意尾斜杠
ensureWorkspaceByDir('/Users/panda/.dsh/mobile-workspace/', 'mobile')
// ↓ workspaceCache.get('/Users/panda/.dsh/mobile-workspace/')
// ↓ 缓存未命中！创建新的 workspace 实例
```

#### 3.2 为什么 cwd 过滤反而更乱？

**推测场景**：
```typescript
// 创建会话时（假设在不同时间或不同代码路径）
const ws1 = await ensureWorkspaceByDir('/Users/panda/.dsh/mobile-workspace', 'mobile')
// ws1.path = '/Users/panda/.dsh/mobile-workspace' (规范化后)

const ws2 = await ensureWorkspaceByDir('/Users/panda/Desktop/dsh', 'pandacc')
// ws2.path = '/Users/panda/Desktop/dsh' (规范化后)

// 会话 A 使用 ws1.path 创建：cwd = '/Users/panda/.dsh/mobile-workspace'
// 会话 B 使用 ws2.path 创建：cwd = '/Users/panda/Desktop/dsh'

// listChats 时
const dir = activeDirOf(channel, userId)  // 返回 '/Users/panda/.dsh/mobile-workspace'
const ws = await ensureWorkspaceByDir(dir, 'mobile')  // 获取 mobile workspace
// ws.path = '/Users/panda/.dsh/mobile-workspace'

const allSessions = ctx.sessions.list()  // 返回所有会话（包括 A、B）
const matchingSessions = allSessions.filter(s => 
  s.header.cwd === ws.path  // 只匹配 cwd = '/Users/panda/.dsh/mobile-workspace'
)
// 理论上应该只返回会话 A

// 但如果出现混合，说明：
// 1. 某些会话的 cwd 被设置为了错误的 workspace.path
// 2. 或者 ws.path 本身不稳定
```

#### 3.3 可能的触发条件

**假设 1：workspace.path 返回不稳定**
- `ctx.workspaceRegistry.create()` 可能每次返回不同实例
- 或者内部存在路径规范化的 Bug

**假设 2：会话创建时 workspace 选择错误**
- `ensureAgent` 在某些代码路径上使用了错误的 workspace
- 例如 resume 流程可能没有正确关联 workspace

**假设 3：ctx.sessions.list() 返回了不该返回的会话**
- 某些会话的 cwd 被错误地设置
- 或者 session.header.cwd 被后续修改（理论上不应该）

---

### 4. 证据链

#### 4.1 已确认的事实
✅ **事实 1**：`workspace.path` 是 `fs.realpath` 规范化的绝对路径  
✅ **事实 2**：`session.header.cwd` 在创建时使用 `workspace.path` 设置  
✅ **事实 3**：`ctx.sessions.list()` 返回所有内存中的会话（跨 workspace）  
✅ **事实 4**：`workspaceCache` 使用原始 dir 字符串作为键  
✅ **事实 5**：cwd 过滤使用精确字符串匹配（`===`）  

#### 4.2 待验证的假设
❓ **假设 1**：同一个物理目录是否有多个 workspace 实例？  
❓ **假设 2**：不同会话的 cwd 实际值是什么？  
❓ **假设 3**：`workspace.path` 在同一目录多次调用是否一致？  
❓ **假设 4**：resume 流程是否正确设置了 cwd？  

#### 4.3 需要的实际数据
🔍 **需要日志**：
```typescript
console.log('[DEBUG] activeDir:', dir)
console.log('[DEBUG] workspace.path:', ws.path)
console.log('[DEBUG] workspace.id:', ws.id)
console.log('[DEBUG] allSessions count:', allSessions.length)

allSessions.forEach(s => {
  console.log(`  Session ${s.id}:`)
  console.log(`    cwd: ${s.header.cwd}`)
  console.log(`    matches: ${s.header.cwd === ws.path}`)
})
```

---

## 🎯 根本原因结论

### 主要原因（高概率）

**原因 A：Workspace 缓存键不规范化导致实例重复**
- `workspaceCache` 使用原始 dir 作为键
- 不同的 dir 字符串（如尾斜杠、软链接）可能指向同一物理目录
- 导致同一目录有多个 workspace 实例，`workspace.path` 不一致

**原因 B：DSH workspace.sessionIds 本身的 Bug**
- 根据已有文档 `DSH_WORKSPACE_BUG_REPORT.md`，`workspace.sessionIds` 已知错误
- 可能是 DSH 内部的 session-path index 不一致
- 改用 cwd 过滤后暴露了更深层的 session.header.cwd 不一致问题

### 次要原因（中概率）

**原因 C：Resume 流程未正确设置 cwd**
- `tryResume` 流程可能没有重新设置 cwd
- 或者使用了错误的 workspace 实例

**原因 D：Session 创建时的竞态条件**
- 并发创建会话时 workspace 实例不稳定
- 或者 `ensureAgent` 的单飞机制有问题

---

## 🔧 修复方向

### 方案 1：修复 Workspace 缓存键（推荐）

**实施方法**：
```typescript
// 修复前
const workspaceCache = new Map<string, Promise<Workspace>>()
function ensureWorkspaceByDir(dir: string, title: string) {
  let p = workspaceCache.get(dir)  // ❌ 使用原始 dir
  // ...
}

// 修复后
import { realpath } from 'node:fs/promises'

const workspaceCache = new Map<string, Promise<Workspace>>()
async function ensureWorkspaceByDir(dir: string, title: string) {
  const canonicalDir = await realpath(dir)  // ✅ 规范化缓存键
  let p = workspaceCache.get(canonicalDir)
  if (!p) {
    p = (async () => {
      await mkdir(dir, { recursive: true })
      return ctx.workspaceRegistry.create(dir, title)
    })()
    workspaceCache.set(canonicalDir, p)
  }
  return p
}
```

**优点**：
- 解决缓存键不一致问题
- 确保同一目录只有一个 workspace 实例
- 与 DSH 的规范化逻辑一致

**风险**：
- 需要异步调用 `realpath`
- 如果目录不存在会失败（需要先 mkdir）

### 方案 2：添加调试日志验证 cwd 值（诊断）

**实施方法**：
```typescript
async function listChats(channel: ImChannel, userId: string): Promise<ChatRow[]> {
  const dir = activeDirOf(channel.name, userId)
  const ws = await ensureWorkspaceByDir(dir, config.workspace?.title ?? 'mobile')
  
  console.log(`[DEBUG] activeDir: ${dir}`)
  console.log(`[DEBUG] workspace.path: ${ws.path}`)
  console.log(`[DEBUG] workspace.id: ${ws.id}`)
  
  const allSessions = ctx.sessions.list()
  console.log(`[DEBUG] Total sessions: ${allSessions.length}`)
  
  const cwdMap = new Map<string, number>()
  allSessions.forEach(s => {
    const cwd = (s.header as any).cwd || 'UNDEFINED'
    cwdMap.set(cwd, (cwdMap.get(cwd) || 0) + 1)
  })
  
  console.log('[DEBUG] CWD distribution:')
  cwdMap.forEach((count, cwd) => {
    console.log(`  ${cwd}: ${count} sessions`)
  })
  
  const matchingSessions = allSessions.filter(s => {
    const sessionCwd = (s.header as { cwd?: string }).cwd
    return sessionCwd === ws.path
  })
  
  console.log(`[DEBUG] Matching sessions: ${matchingSessions.length}`)
  // ...
}
```

**用途**：
- 验证实际的 cwd 分布
- 确认是否有多个 workspace.path 值
- 定位具体哪些会话的 cwd 不匹配

### 方案 3：强制使用 workspace.sessionIds（回退）

**实施方法**：
```typescript
// 回退到使用 workspace.sessionIds，但添加验证
const sessionIds = ws.sessionIds
console.log(`[DEBUG] workspace.sessionIds count: ${sessionIds.length}`)

// 验证每个 session 的 cwd
for (const sid of sessionIds) {
  const session = ctx.sessions.get(sid)
  if (session) {
    const cwd = (session.header as any).cwd
    if (cwd !== ws.path) {
      console.warn(`[WARNING] Session ${sid} cwd mismatch: ${cwd} !== ${ws.path}`)
    }
  }
}
```

**优点**：
- 依赖 DSH 内部的过滤逻辑
- 如果 DSH 修复了 Bug，自动生效

**缺点**：
- 已知 `workspace.sessionIds` 有 Bug
- 只是回到原来的错误状态

---

## 📋 下一步行动

### 立即行动（诊断验证）
1. **部署方案 2**：添加详细的 cwd 调试日志
2. **重启 dsh web** 并测试 `/chat` 命令
3. **收集日志**：
   - 实际的 `workspace.path` 值
   - 所有 session 的 cwd 分布
   - matching sessions 的具体 id

### 验证后行动（根据日志结果）
- **如果 cwd 值混乱**：实施方案 1（修复缓存键）
- **如果 workspace.path 不稳定**：向 DSH 团队报告 Bug
- **如果 cwd 值正确但过滤失败**：检查过滤逻辑本身

---

## 📝 技术债务登记

### 已识别的技术债务
1. **TD-001**：`workspaceCache` 缓存键未规范化
   - 风险等级：🔴 高
   - 影响范围：workspace 实例管理
   
2. **TD-002**：依赖 DSH 的 `workspace.sessionIds`（已知有 Bug）
   - 风险等级：🔴 高
   - 影响范围：会话列表过滤
   
3. **TD-003**：`activeWorkspace` 未持久化
   - 风险等级：🟡 中
   - 影响范围：重启后丢失用户选择

---

## 📊 侦察成果汇总

### ✅ 已完成
- ✅ 追踪 listChats 当前实现
- ✅ 分析 DSH workspace 架构
- ✅ 定位 workspace 缓存机制问题
- ✅ 联网查询 DSH 官方文档
- ✅ 提出 3 个修复方案

### ⏳ 待完成
- ⏳ 验证实际 cwd 值分布（需要运行时日志）
- ⏳ 确认 workspace.path 是否稳定
- ⏳ 测试修复方案效果

---

**侦察员**：Beta  
**报告状态**：✅ 完成  
**可信度**：⭐⭐⭐⭐ (4/5) - 基于代码分析和官方文档，待运行时日志验证  
**交付时间**：2026-08-20 13:48:47 +08:00  

---

🌿 **香草少校批注**：Beta 侦察员的分析深度符合预期。核心疑点已定位：workspace 缓存键未规范化。建议立即部署诊断日志验证假设，然后实施方案 1 修复根本原因。
