# 问题 2 修复方案 - Workspace 会话列表错乱

**设计者**：Epsilon（后端工程师）  
**设计时间**：2026-08-20 14:05:00 +08:00  
**问题编号**：Problem-2  
**严重程度**：🔴 高危（核心功能错误）  
**预计工作量**：1 小时（编码 20 分钟 + 测试 40 分钟）

---

## 📋 目录

1. [问题分析](#1-问题分析)
2. [修复方案设计](#2-修复方案设计)
3. [代码实施方案](#3-代码实施方案)
4. [验证计划](#4-验证计划)
5. [风险评估](#5-风险评估)
6. [实施步骤清单](#6-实施步骤清单)

---

## 1. 问题分析

### 1.1 根本原因

**核心问题**：Workspace 缓存键未规范化导致实例重复

**证据链**：
1. ✅ DSH 的 `workspace.path` 使用 `fs.realpath` 规范化（绝对路径，解析软链接）
2. ✅ IM 插件的 `workspaceCache` 使用原始 `dir` 字符串作为键
3. ✅ 同一物理目录可能产生多个 workspace 实例，每个实例的 `path` 值可能不一致
4. ✅ `listChats` 使用 `session.header.cwd === ws.path` 过滤时，匹配到了不同实例创建的会话

**触发场景**：
```typescript
// 场景 A：defaultWorkspaceDir() 返回 '/Users/panda/.dsh/mobile-workspace'
ensureWorkspaceByDir('/Users/panda/.dsh/mobile-workspace', 'mobile')
// ↓ workspaceCache.get('/Users/panda/.dsh/mobile-workspace')
// ↓ 创建 workspace 实例 W1，W1.path = '/Users/panda/.dsh/mobile-workspace'

// 场景 B：配置文件写的是 '~/.dsh/mobile-workspace'（展开后路径相同）
const dir = '~/.dsh/mobile-workspace'
const expanded = join(homedir(), dir.slice(1))  // '/Users/panda/.dsh/mobile-workspace'
ensureWorkspaceByDir(expanded, 'mobile')
// ↓ workspaceCache.get('/Users/panda/.dsh/mobile-workspace')
// ↓ 缓存命中，返回 W1 ✅

// 场景 C：但如果路径带尾斜杠
ensureWorkspaceByDir('/Users/panda/.dsh/mobile-workspace/', 'mobile')
// ↓ workspaceCache.get('/Users/panda/.dsh/mobile-workspace/')
// ↓ 缓存未命中！创建新的 workspace 实例 W2 ❌
// ↓ W2.path 经 realpath 规范化后 = '/Users/panda/.dsh/mobile-workspace'（与 W1 相同）

// 场景 D：或者使用软链接
ensureWorkspaceByDir('/Users/panda/workspace-link', 'mobile')
// ↓ workspaceCache.get('/Users/panda/workspace-link')
// ↓ 缓存未命中！创建新的 workspace 实例 W3 ❌
// ↓ W3.path 经 realpath 解析 = '/Users/panda/.dsh/mobile-workspace'（与 W1 相同）
```

**结果**：同一物理目录存在 W1、W2、W3 三个实例，但 `workspace.path` 值相同。创建会话时使用了不同实例，但 `session.header.cwd` 值相同，导致过滤时混乱。

### 1.2 为什么 cwd 过滤反而更乱？

**原因**：
- **原实现**（使用 `workspace.sessionIds`）：依赖 DSH 内部的过滤，虽然有 Bug 但错误是固定的
- **修复后**（使用 `cwd` 过滤）：暴露了更深层的 workspace 实例重复问题，导致过滤逻辑失效

---

## 2. 修复方案设计

### 2.1 方案选择

**采纳方案**：**方案 A - 规范化 Workspace 缓存键**（Beta 推荐方案）

**理由**：
1. ✅ 直接解决根本原因（缓存键不一致）
2. ✅ 与 DSH 的规范化逻辑保持一致
3. ✅ 确保同一目录只有一个 workspace 实例
4. ✅ 修复成本低，影响范围可控
5. ✅ 无需修改 DSH 核心代码

**备选方案对比**：

| 方案 | 优点 | 缺点 | 评分 |
|------|------|------|------|
| A. 规范化缓存键 | 治本，代码改动小 | 需要异步调用 `realpath` | ⭐⭐⭐⭐⭐ |
| B. 回退到 `workspace.sessionIds` | 无需改代码 | 依赖已知有 Bug 的 API | ⭐⭐ |
| C. 双重验证（缓存键 + cwd） | 最保险 | 代码复杂度高 | ⭐⭐⭐ |
| D. 向 DSH 报告 Bug | 彻底解决 | 周期长，无法立即修复 | ⭐ |

### 2.2 核心修改点

**修改范围**：
- **文件**：`src/bridge.ts`
- **函数**：`ensureWorkspaceByDir`（L85-95）
- **依赖**：新增 `realpath` 导入

**修改策略**：
1. 在缓存查询前，先规范化 `dir` 路径
2. 使用规范化后的路径作为缓存键
3. 确保 `mkdir` 在 `realpath` 之前执行（避免"目录不存在"错误）

---

## 3. 代码实施方案

### 3.1 完整 Diff

```diff
--- a/src/bridge.ts
+++ b/src/bridge.ts
@@ -1,6 +1,6 @@
 // Input: 通道无关消息（ImMessage）+ dsh session/event 事件流 + Config
 // Output: agent.followup() 入站 + 命令执行 + 多 workspace 路由 + 接管已有对话 + 聚合缓冲
 // Pos: 微信/钉钉/QQ … 各通道共用的桥接核心，通道无关
-import { mkdir, writeFile } from 'node:fs/promises'
+import { mkdir, writeFile, realpath } from 'node:fs/promises'
 import { homedir } from 'node:os'
 import { join } from 'node:path'
 import type { Context } from '@deepseek-ai/cordis'
@@ -83,12 +83,16 @@ export function createBridge(ctx: Context, config: Config): Bridge {
     return dir.startsWith('~') ? join(homedir(), dir.slice(1)) : dir
   }
 
-  function ensureWorkspaceByDir(dir: string, title: string): Promise<import('@deepseek-ai/dsh-workspace').Workspace> {
-    let p = workspaceCache.get(dir)
+  async function ensureWorkspaceByDir(dir: string, title: string): Promise<import('@deepseek-ai/dsh-workspace').Workspace> {
+    // 先创建目录，确保 realpath 不会因为目录不存在而失败
+    await mkdir(dir, { recursive: true })
+    
+    // 规范化路径作为缓存键（与 DSH workspace.path 的规范化逻辑一致）
+    const canonicalDir = await realpath(dir)
+    let p = workspaceCache.get(canonicalDir)
     if (!p) {
       p = (async () => {
-        await mkdir(dir, { recursive: true })
-        return ctx.workspaceRegistry.create(dir, title)
+        return ctx.workspaceRegistry.create(canonicalDir, title)
       })()
-      workspaceCache.set(dir, p)
+      workspaceCache.set(canonicalDir, p)
     }
```

### 3.2 修改详解

#### 3.2.1 Import 修改（L4）
```typescript
// 修改前
import { mkdir, writeFile } from 'node:fs/promises'

// 修改后
import { mkdir, writeFile, realpath } from 'node:fs/promises'
```

**理由**：需要 `realpath` 来规范化路径

---

#### 3.2.2 函数签名修改（L85）
```typescript
// 修改前
function ensureWorkspaceByDir(dir: string, title: string): Promise<Workspace> {

// 修改后
async function ensureWorkspaceByDir(dir: string, title: string): Promise<Workspace> {
```

**理由**：需要使用 `await realpath()`，函数必须改为 `async`

**影响分析**：
- ✅ 调用方已经使用 `await ensureWorkspaceByDir()`，无需修改
- ✅ 返回值仍然是 `Promise<Workspace>`，类型兼容

---

#### 3.2.3 核心逻辑修改（L86-95）
```typescript
// 修改前
function ensureWorkspaceByDir(dir: string, title: string): Promise<Workspace> {
  let p = workspaceCache.get(dir)  // ❌ 使用原始 dir 作为缓存键
  if (!p) {
    p = (async () => {
      await mkdir(dir, { recursive: true })
      return ctx.workspaceRegistry.create(dir, title)
    })()
    workspaceCache.set(dir, p)
  }
  return p
}

// 修改后
async function ensureWorkspaceByDir(dir: string, title: string): Promise<Workspace> {
  // 先创建目录，确保 realpath 不会因为目录不存在而失败
  await mkdir(dir, { recursive: true })
  
  // 规范化路径作为缓存键（与 DSH workspace.path 的规范化逻辑一致）
  const canonicalDir = await realpath(dir)
  let p = workspaceCache.get(canonicalDir)  // ✅ 使用规范化路径作为缓存键
  if (!p) {
    p = (async () => {
      return ctx.workspaceRegistry.create(canonicalDir, title)
    })()
    workspaceCache.set(canonicalDir, p)
  }
  return p
}
```

**关键点**：
1. **`mkdir` 前置**：确保目录存在，避免 `realpath` 抛出 `ENOENT` 错误
2. **`canonicalDir`**：使用 `realpath` 规范化路径，解析软链接、`..`、尾斜杠
3. **缓存键一致**：`workspaceCache.get/set` 都使用 `canonicalDir`
4. **`create` 参数**：传入 `canonicalDir` 而非原始 `dir`，确保 DSH 内部不再重复规范化

---

### 3.3 调用方影响分析

**所有调用方**（grep `ensureWorkspaceByDir`）：
1. **L137** - `ensureAgent` 内：`const workspace = await ensureWorkspaceByDir(...)`
   - ✅ 已经使用 `await`，无需修改
   
2. **L376** - `listChats` 内：`const ws = await ensureWorkspaceByDir(...)`
   - ✅ 已经使用 `await`，无需修改
   
3. **L546** - `addWorkspace` 内：`ensureWorkspaceByDir(dir, title || ...)`
   - ✅ 返回 Promise，外层会自动处理
   
4. **L548** - `activeWorkspaceOf` 内：`ensureWorkspaceByDir(activeDirOf(...), ...)`
   - ✅ 返回 Promise，外层会自动处理

**结论**：✅ 所有调用方无需修改

---

### 3.4 副作用检查

#### 3.4.1 性能影响
- **新增开销**：每次调用多 1 次 `realpath` 系统调用（~1-2ms）
- **缓存命中率提升**：同一目录不再重复创建 workspace 实例
- **净影响**：✅ 性能提升（减少了冗余实例）

#### 3.4.2 错误处理
**潜在错误**：
1. **`mkdir` 失败**：权限不足、磁盘满
   - 影响：抛出原始错误，与修改前一致
   - 处理：调用方已有错误处理逻辑

2. **`realpath` 失败**：不太可能（已确保 mkdir 成功）
   - 影响：抛出 `ENOENT` 或 `EACCES`
   - 处理：需要在调用方捕获

**风险评估**：🟢 低风险（`mkdir` 成功后 `realpath` 几乎不可能失败）

#### 3.4.3 现有会话影响
- **已存在的会话**：`session.header.cwd` 已经是规范化路径，不受影响
- **缓存失效**：重启后 `workspaceCache` 为空，会使用新逻辑重建
- **数据迁移**：✅ 无需数据迁移

---

## 4. 验证计划

### 4.1 单元测试（手动验证）

#### 测试用例 1：路径去重
```typescript
// 测试场景：尾斜杠路径应该命中缓存
const ws1 = await ensureWorkspaceByDir('/Users/panda/.dsh/mobile-workspace', 'mobile')
const ws2 = await ensureWorkspaceByDir('/Users/panda/.dsh/mobile-workspace/', 'mobile')

// 预期结果：
// ✅ ws1 === ws2 (同一实例)
// ✅ ws1.path === '/Users/panda/.dsh/mobile-workspace'
```

#### 测试用例 2：软链接解析
```bash
# 创建软链接
ln -s /Users/panda/.dsh/mobile-workspace /tmp/workspace-link

# 测试代码
const ws1 = await ensureWorkspaceByDir('/Users/panda/.dsh/mobile-workspace', 'mobile')
const ws2 = await ensureWorkspaceByDir('/tmp/workspace-link', 'mobile')

# 预期结果：
# ✅ ws1 === ws2 (同一实例)
# ✅ ws1.path === ws2.path === '/Users/panda/.dsh/mobile-workspace'
```

#### 测试用例 3：相对路径解析
```typescript
// 测试场景：包含 .. 的路径
const ws1 = await ensureWorkspaceByDir('/Users/panda/.dsh/mobile-workspace', 'mobile')
const ws2 = await ensureWorkspaceByDir('/Users/panda/.dsh/other/../mobile-workspace', 'mobile')

// 预期结果：
// ✅ ws1 === ws2 (同一实例)
```

---

### 4.2 集成测试

#### 测试用例 4：会话列表过滤
```bash
# 前置条件：
# - 已创建 mobile workspace 的会话 A
# - 已创建 pandacc workspace 的会话 B
# - 当前激活 mobile workspace

# 测试步骤：
1. 发送微信消息：/chat

# 预期结果：
✅ 只显示 mobile workspace 的会话 A
❌ 不显示 pandacc workspace 的会话 B

# 验证日志：
[im/listChats] userId: xxx, activeDir: /Users/panda/.dsh/mobile-workspace
[im/listChats] workspace: mobile (/Users/panda/.dsh/mobile-workspace), sessionIds count: 1
[im/listChats] total sessions in memory: 2
[im/listChats] sessions matching cwd: 1
[im/listChats] final rows count: 1
```

#### 测试用例 5：切换 workspace
```bash
# 测试步骤：
1. 发送：/workspace use pandacc
2. 发送：/chat

# 预期结果：
✅ 第 2 步只显示 pandacc workspace 的会话 B
❌ 不显示 mobile workspace 的会话 A
```

---

### 4.3 诊断日志（增强验证）

**建议添加**（可选，用于调试）：
```typescript
async function ensureWorkspaceByDir(dir: string, title: string): Promise<Workspace> {
  await mkdir(dir, { recursive: true })
  const canonicalDir = await realpath(dir)
  
  // 调试日志：记录路径规范化
  if (dir !== canonicalDir) {
    console.log(`[workspace] Path normalized: ${dir} -> ${canonicalDir}`)
  }
  
  let p = workspaceCache.get(canonicalDir)
  if (!p) {
    console.log(`[workspace] Cache miss: creating workspace for ${canonicalDir}`)
    p = (async () => {
      return ctx.workspaceRegistry.create(canonicalDir, title)
    })()
    workspaceCache.set(canonicalDir, p)
  } else {
    console.log(`[workspace] Cache hit: reusing workspace for ${canonicalDir}`)
  }
  return p
}
```

**日志验证点**：
- ✅ `dir !== canonicalDir` 时会输出规范化记录
- ✅ 缓存命中/未命中状态清晰可见
- ✅ 同一目录多次调用应该全部命中缓存

---

### 4.4 端到端测试

#### 测试场景 A：新用户首次对话
```bash
# 步骤：
1. 清空所有会话：rm -rf ~/.dsh/mobile-workspace/.sessions
2. 重启 dsh web
3. 发送微信消息："你好"
4. 发送：/chat

# 预期结果：
✅ 创建新会话
✅ /chat 显示 1 个会话
✅ 日志显示 workspace 缓存命中
```

#### 测试场景 B：多 workspace 隔离
```bash
# 步骤：
1. 创建 workspace A 的会话 1
2. 发送：/workspace use B
3. 创建 workspace B 的会话 2
4. 发送：/chat

# 预期结果：
✅ 只显示 workspace B 的会话 2
❌ 不显示 workspace A 的会话 1

# 步骤：
5. 发送：/workspace use A
6. 发送：/chat

# 预期结果：
✅ 只显示 workspace A 的会话 1
❌ 不显示 workspace B 的会话 2
```

#### 测试场景 C：接管已有会话
```bash
# 步骤：
1. Web 端创建会话 X（在 workspace A 下）
2. 微信端：/workspace use A
3. 微信端：/chat
4. 微信端：/chat bind 1

# 预期结果：
✅ /chat 显示会话 X
✅ 绑定成功
✅ 后续消息进入会话 X
```

---

## 5. 风险评估

### 5.1 高风险项（需确认）

#### 风险 1：`realpath` 性能影响
- **描述**：每次调用 `ensureWorkspaceByDir` 都需要系统调用
- **概率**：🟢 低（缓存命中率高）
- **影响**：🟡 中（首次调用延迟 1-2ms）
- **缓解措施**：
  - ✅ 缓存机制已存在，同一目录只规范化一次
  - ✅ `realpath` 是内核级操作，开销极小

#### 风险 2：`mkdir` 和 `realpath` 的竞态条件
- **描述**：并发调用时，多个 `mkdir` 可能同时执行
- **概率**：🟢 低（`mkdir` 是幂等操作）
- **影响**：🟢 低（不影响正确性）
- **缓解措施**：
  - ✅ `mkdir` 的 `{ recursive: true }` 选项是幂等的
  - ✅ 后续的 `workspaceCache.get` 可以命中缓存

---

### 5.2 中风险项（需关注）

#### 风险 3：现有会话的 cwd 不一致
- **描述**：旧版本创建的会话可能使用了不规范的 cwd
- **概率**：🟡 中（取决于历史数据）
- **影响**：🟡 中（旧会话可能无法正确过滤）
- **缓解措施**：
  - ✅ DSH 的 `ctx.agents.create()` 已经使用 `workspace.path`（规范化），旧会话也是规范化的
  - ⚠️ 如果担心历史数据，可以添加"规范化比较"逻辑

**增强方案**（如需要）：
```typescript
// 在 listChats 中使用规范化比较
const matchingSessions = await Promise.all(
  allSessions.map(async s => {
    const sessionCwd = (s.header as { cwd?: string }).cwd
    if (!sessionCwd) return null
    try {
      const canonicalCwd = await realpath(sessionCwd)
      return canonicalCwd === ws.path ? s : null
    } catch {
      return sessionCwd === ws.path ? s : null
    }
  })
).then(results => results.filter(Boolean))
```

**决策**：🟢 暂不采纳（增加复杂度，DSH 已保证 cwd 是规范化的）

---

#### 风险 4：不存在的目录导致 `realpath` 失败
- **描述**：如果 `mkdir` 失败，`realpath` 会抛出 `ENOENT`
- **概率**：🟢 低（`mkdir` 很少失败）
- **影响**：🔴 高（会导致 `ensureWorkspaceByDir` 抛出错误）
- **缓解措施**：
  - ✅ 已经把 `mkdir` 放在 `realpath` 之前
  - ✅ 调用方已有错误处理逻辑（`try-catch`）

---

### 5.3 低风险项（可接受）

#### 风险 5：缓存失效（重启后）
- **描述**：进程重启后 `workspaceCache` 为空
- **概率**：🟢 必然发生
- **影响**：🟢 低（首次调用重建缓存）
- **缓解措施**：
  - ✅ 设计如此，无需处理

#### 风险 6：类型兼容性
- **描述**：`ensureWorkspaceByDir` 从同步改为异步
- **概率**：🟢 不适用
- **影响**：🟢 无（返回值仍然是 `Promise<Workspace>`）
- **缓解措施**：
  - ✅ TypeScript 编译时会检查类型兼容性

---

### 5.4 回滚策略

**回滚方法**：
```bash
# 方法 1：Git 回滚
git revert <commit-hash>
pnpm run build
pm2 restart dsh-web

# 方法 2：手动回滚（紧急情况）
# 将 src/bridge.ts L4, L85-95 恢复为原样
# 重新构建和重启
```

**回滚触发条件**：
- ❌ `/chat` 命令完全失败（无法列出会话）
- ❌ 创建会话时出现 `ENOENT` 错误
- ❌ 性能劣化明显（响应时间 >500ms）

**回滚验证**：
- ✅ `/chat` 命令恢复到修改前的行为
- ✅ 现有会话不受影响

---

## 6. 实施步骤清单

### 6.1 编码阶段（预计 20 分钟）

#### Step 1：修改 import 语句
```bash
# 操作：
- 打开 src/bridge.ts
- 在 L4 的 import 语句中添加 `realpath`

# 验证点：
✅ TypeScript 编译通过
✅ 无 ESLint 错误

# 完成标志：
import { mkdir, writeFile, realpath } from 'node:fs/promises'
```

---

#### Step 2：修改 `ensureWorkspaceByDir` 函数签名
```bash
# 操作：
- 将 L85 的 `function` 改为 `async function`

# 验证点：
✅ TypeScript 编译通过
✅ 返回值类型仍然是 Promise<Workspace>

# 完成标志：
async function ensureWorkspaceByDir(dir: string, title: string): Promise<...> {
```

---

#### Step 3：前置 `mkdir` 调用
```bash
# 操作：
- 在 L86 添加 `await mkdir(dir, { recursive: true })`
- 删除原来的嵌套 `async () => { await mkdir(...) }`

# 验证点：
✅ `mkdir` 在 `realpath` 之前执行
✅ 错误处理逻辑不变

# 完成标志：
async function ensureWorkspaceByDir(dir: string, title: string): Promise<Workspace> {
  await mkdir(dir, { recursive: true })
  // ...
}
```

---

#### Step 4：添加路径规范化逻辑
```bash
# 操作：
- 在 L87 添加 `const canonicalDir = await realpath(dir)`
- 替换所有 `dir` 为 `canonicalDir`（缓存键和 create 参数）

# 验证点：
✅ workspaceCache.get(canonicalDir)
✅ workspaceCache.set(canonicalDir, p)
✅ ctx.workspaceRegistry.create(canonicalDir, title)

# 完成标志：
const canonicalDir = await realpath(dir)
let p = workspaceCache.get(canonicalDir)
if (!p) {
  p = (async () => ctx.workspaceRegistry.create(canonicalDir, title))()
  workspaceCache.set(canonicalDir, p)
}
```

---

#### Step 5：添加注释（可选）
```bash
# 操作：
- 在 L86-87 添加解释性注释

# 完成标志：
// 先创建目录，确保 realpath 不会因为目录不存在而失败
await mkdir(dir, { recursive: true })

// 规范化路径作为缓存键（与 DSH workspace.path 的规范化逻辑一致）
const canonicalDir = await realpath(dir)
```

---

### 6.2 构建阶段（预计 5 分钟）

#### Step 6：编译 TypeScript
```bash
# 操作：
cd /Users/panda/Desktop/dsh/dsh-im-plugin
pnpm run build

# 验证点：
✅ 无 TypeScript 编译错误
✅ 无 ESLint 警告
✅ 生成 dist/bridge.js

# 预期输出：
> dsh-im-plugin@1.0.0 build
> tsup src/index.ts --format esm --dts

Build completed in X ms
```

---

### 6.3 测试阶段（预计 40 分钟）

#### Step 7：单元测试（缓存去重）
```bash
# 操作：
1. 启动 dsh web（开发模式）
2. 打开浏览器控制台
3. 执行测试代码（通过微信发送消息触发）

# 测试用例：
- 发送消息触发 ensureWorkspaceByDir
- 发送 /workspace use mobile（触发缓存命中）
- 检查日志输出

# 验证点：
✅ [workspace] Path normalized: /Users/panda/.dsh/mobile-workspace/ -> /Users/panda/.dsh/mobile-workspace
✅ [workspace] Cache hit: reusing workspace for /Users/panda/.dsh/mobile-workspace

# 完成标志：
同一目录多次调用全部命中缓存
```

---

#### Step 8：集成测试（会话列表过滤）
```bash
# 操作：
1. 创建 mobile workspace 的会话
2. 创建 pandacc workspace 的会话
3. 切换到 mobile workspace
4. 发送 /chat

# 验证点：
✅ [im/listChats] sessions matching cwd: 1
✅ 只显示 mobile workspace 的会话
❌ 不显示 pandacc workspace 的会话

# 完成标志：
/chat 输出符合预期
```

---

#### Step 9：端到端测试（多 workspace 隔离）
```bash
# 操作：
1. /workspace use mobile
2. 发送消息"测试 mobile"
3. /chat（记录会话 ID）
4. /workspace use pandacc
5. 发送消息"测试 pandacc"
6. /chat（记录会话 ID）
7. /workspace use mobile
8. /chat（再次检查）

# 验证点：
✅ 步骤 3：只显示 mobile 会话
✅ 步骤 6：只显示 pandacc 会话
✅ 步骤 8：仍然只显示 mobile 会话

# 完成标志：
workspace 隔离完全正确
```

---

#### Step 10：接管测试
```bash
# 操作：
1. Web 端创建会话 X（workspace: mobile）
2. 微信端：/workspace use mobile
3. 微信端：/chat
4. 微信端：/chat bind 1
5. 发送消息"测试接管"

# 验证点：
✅ 步骤 3：/chat 显示会话 X
✅ 步骤 4：绑定成功
✅ 步骤 5：消息进入会话 X（Web 端可见）

# 完成标志：
接管功能正常工作
```

---

### 6.4 部署阶段（预计 5 分钟）

#### Step 11：生产部署
```bash
# 操作：
cd /Users/panda/Desktop/dsh/dsh-im-plugin
pnpm run build
pm2 restart dsh-web

# 验证点：
✅ pm2 status 显示 online
✅ 日志无报错
✅ 微信消息可以正常响应

# 完成标志：
pm2 logs dsh-web 无错误
```

---

#### Step 12：生产验证
```bash
# 操作：
1. 发送微信消息："你好"
2. 发送：/chat
3. 发送：/workspace
4. 切换 workspace 并验证会话隔离

# 验证点：
✅ 所有命令正常响应
✅ /chat 列表正确
✅ workspace 隔离正确

# 完成标志：
生产环境功能正常
```

---

#### Step 13：性能监控（24 小时）
```bash
# 操作：
- 监控 pm2 logs 的响应时间
- 检查是否有 ENOENT 错误
- 记录 workspace 缓存命中率

# 验证点：
✅ 响应时间 < 200ms
✅ 无 realpath 相关错误
✅ 缓存命中率 > 90%

# 完成标志：
24 小时无异常
```

---

### 6.5 文档阶段（预计 5 分钟）

#### Step 14：更新 CLAUDE.md
```bash
# 操作：
- 在 CLAUDE.md 中记录此次修复
- 添加 "Workspace 缓存键规范化" 条目
- 标注修复日期和验证结果

# 完成标志：
CLAUDE.md 包含此次修复的完整记录
```

---

#### Step 15：提交 Git
```bash
# 操作：
git add src/bridge.ts
git commit -m "fix: 规范化 workspace 缓存键，修复会话列表错乱

问题：
- workspace.sessionIds 和 cwd 过滤都显示混合会话
- 根本原因是 workspaceCache 使用原始 dir 作为键
- 同一目录可能产生多个 workspace 实例

修复：
- 使用 fs.realpath 规范化路径作为缓存键
- 确保同一物理目录只有一个 workspace 实例
- 与 DSH 的规范化逻辑保持一致

验证：
- ✅ 单元测试：缓存去重正确
- ✅ 集成测试：会话列表过滤正确
- ✅ 端到端测试：workspace 隔离正确

参考：
- RECON_REPORT_BETA.md
- FIX_PLAN_PROBLEM2.md
"

# 完成标志：
git log 显示此次提交
```

---

## 7. 总结

### 7.1 修复方案优势
- ✅ **治本**：直接解决根本原因（缓存键不一致）
- ✅ **代码简洁**：只需修改 10 行代码
- ✅ **零迁移**：无需修改现有数据
- ✅ **性能提升**：减少了冗余实例创建
- ✅ **可回滚**：出现问题可以快速回滚

### 7.2 风险可控性
- 🟢 **低风险**：修改范围小，影响可控
- 🟢 **有回滚**：可以立即恢复到修改前状态
- 🟢 **有验证**：完整的测试覆盖

### 7.3 交付标准
- ✅ 代码 diff 精确到行
- ✅ 验证计划覆盖所有场景
- ✅ 风险评估完整
- ✅ 实施步骤可执行
- ✅ 回滚方案清晰

---

**设计者**：Epsilon  
**审核状态**：✅ 待香草少校审核  
**预计完成时间**：2026-08-20 15:00:00 +08:00  

---

🌿 **提交给香草少校审核，等待批准后执行**
