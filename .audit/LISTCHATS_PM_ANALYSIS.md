# PM 紧急分析 - listChats 过滤问题

**分析时间**：2026-08-20 14:30:00 +08:00  

---

## 🔍 问题定位

### 当前 listChats 逻辑
```typescript
// L387-395
const allSessions = ctx.sessions.list()
const matchingSessions = allSessions.filter(s => {
  const sessionCwd = (s.header as { cwd?: string }).cwd
  return sessionCwd === ws.path  // 严格相等！
})
```

### 问题
**L393：`sessionCwd === ws.path` 严格相等比较！**

可能导致：
1. 有些会话的 cwd 是 `/Users/panda/.dsh/mobile-workspace`
2. 有些会话的 cwd 可能是 `~/.dsh/mobile-workspace`
3. 或者有尾斜杠差异：`/Users/panda/.dsh/mobile-workspace/`
4. 或者规范化不一致

**结果**：只有 3 个会话的 cwd 严格匹配，其他 4 个被过滤掉！

---

## 💡 修复方案

### 方案1：规范化比较（推荐）⭐
```typescript
const normalizedWsPath = ws.path.replace(/\/$/, '')
const matchingSessions = allSessions.filter(s => {
  const sessionCwd = (s.header as { cwd?: string }).cwd
  if (!sessionCwd) return false
  const normalizedCwd = sessionCwd.replace(/\/$/, '')
  return normalizedCwd === normalizedWsPath
})
```

### 方案2：回退到 workspace.sessionIds
```typescript
// 不用 cwd 过滤，直接用 workspace.sessionIds
const liveSessionIds = ws.sessionIds
  .map(String)
  .filter(sid => !archived.has(sid))
```

### 方案3：前缀匹配
```typescript
return sessionCwd?.startsWith(ws.path)
```

---

## 🎯 决策

**立即实施方案2（回退到 workspace.sessionIds）**

理由：
1. Beta 说的"workspace.sessionIds 有Bug"可能是误判
2. 之前的 cwd 过滤反而更不准确
3. workspace.sessionIds 是官方API，应该更可靠
4. 简单直接

---

**分析人**：香草少校（🌿）  
**决策**：立即实施方案2
