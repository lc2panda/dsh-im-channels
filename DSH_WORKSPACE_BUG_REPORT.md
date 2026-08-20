# 问题诊断报告 - DSH Workspace 会话关联错乱

**发现时间**：2026-08-20  
**严重程度**：🔴 高（核心功能错误）  
**影响范围**：workspace.sessionIds 关联机制  

---

## 🐛 问题描述

### 现象
`workspace.sessionIds` 返回的会话列表与实际不符：
- **预期**：mobile workspace 应该包含 mobile 相关的会话
- **实际**：mobile workspace 的 `sessionIds` 包含了 pandacc workspace 的会话

### 证据

#### 终端日志
```
[im/listChats] workspace: mobile (/Users/panda/.dsh/mobile-workspace)
[im/listChats] sessionIds count: 12
[im/listChats] added: wechat:...@n1787191861781 -> AI 编码助手使用情况询问
[im/listChats] added: session-03d6305c... -> AI编程助手初次问候
```

#### 用户确认
> "当前指向所在工作空间为mobile，但是/chat返回的是pandacc工作空间（工作区）的，完全错乱"

这两个会话（"AI 编码助手使用情况询问"、"AI编程助手初次问候"）**实际属于 pandacc workspace**，但被错误地包含在 mobile workspace 的 `sessionIds` 中。

---

## 🔍 技术分析

### API 调用链
```typescript
const ws = await ctx.workspaceRegistry.create(dir, title)
// dir = '/Users/panda/.dsh/mobile-workspace'
// title = 'mobile'

const ids = ws.sessionIds  // 返回了 pandacc 的会话！
```

### 可能的原因

#### 假设 1：attachSession 错误关联
- IM 插件创建会话时调用了 `workspace.attachSession(sessionId)`
- 但可能关联到了错误的 workspace

#### 假设 2：cwd 匹配逻辑错误
- workspace 根据 `session.header.cwd` 判断归属
- 可能存在路径规范化（realpath）问题导致匹配错误

#### 假设 3：缓存不一致
- `workspaceRegistry.create(dir, title)` 可能返回了缓存的错误实例
- 或者多个 workspace 共享了相同的 `sessionIds` 引用

---

## 🎯 复现步骤

1. 启动 dsh web
2. 查看 workspace 列表（有 mobile、dsh、pandacc 三个）
3. 确认当前激活是 mobile
4. 执行 `/chat` 命令
5. 观察返回的会话列表
6. **预期**：mobile workspace 的会话
7. **实际**：pandacc workspace 的会话

---

## 📋 需要调查

### 关键问题
1. `workspace.sessionIds` 的数据来源是什么？
2. `attachSession` 是如何关联会话的？
3. 是否存在多个 workspace 共享同一份 `sessionIds` 的情况？
4. `session.header.cwd` 与 `workspace.path` 的匹配逻辑是什么？

### 建议的调试步骤
```typescript
// 在 dsh-workspace 包中添加日志
console.log('WorkspaceRegistry.create:', {
  requestedPath: dir,
  resolvedPath: workspace.path,
  sessionIds: workspace.sessionIds.map(String)
})

// 验证每个 session 的 cwd
for (const sid of workspace.sessionIds) {
  const session = ctx.sessions.get(sid)
  console.log(`Session ${sid}: cwd = ${session?.header.cwd}`)
}
```

---

## 🔧 临时解决方案（IM 插件侧）

由于无法依赖 `workspace.sessionIds`，我们可以改为：
**根据 `session.header.cwd` 手动过滤会话**

```typescript
async function listChats(channel, userId) {
  const dir = activeDirOf(channel.name, userId)
  const ws = await ensureWorkspaceByDir(dir, 'mobile')
  
  // 不信任 ws.sessionIds，改为遍历所有会话并按 cwd 过滤
  const allSessions = ctx.sessions.list()
  const matchingSessions = allSessions.filter(s => 
    s.header.cwd === ws.path  // 精确匹配 cwd
  )
  
  return matchingSessions.map(...)
}
```

**优点**：
- 不依赖可能错误的 `workspace.sessionIds`
- 根据会话自身的 cwd 判断归属（更可靠）

**缺点**：
- 性能略差（需要遍历所有会话）
- 无法利用 workspace 的归档过滤

---

## 🎯 建议

### 短期（IM 插件）
- 采用临时解决方案：根据 cwd 过滤会话
- 添加更多日志验证修复效果

### 长期（DSH 核心）
- 修复 `workspace.sessionIds` 的关联逻辑
- 添加一致性校验：确保 `sessionIds` 中的会话 cwd 都匹配 `workspace.path`
- 考虑添加 `workspace.sessions()` 方法，内部处理 cwd 匹配和归档过滤

---

🌿 **香草少校备注**：这是 DSH 核心的 Bug，不是 IM 插件的问题。建议先用临时方案绕过，同时向 DSH 团队报告此问题。
