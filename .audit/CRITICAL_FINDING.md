# 🚨 紧急发现 - listChats 致命缺陷

**发现时间**：2026-08-20 13:50:30 +08:00  
**严重程度**：🔴 关键  

---

## 🐛 发现的问题

### 位置
`src/bridge.ts:384-387`

### 问题代码
```typescript
const matchingSessions = allSessions.filter(s => {
  const sessionCwd = (s.header as { cwd?: string }).cwd
  return sessionCwd === ws.path  // ❌ 严格相等比较！
})
```

### 致命缺陷

**问题**：使用 `===` 严格比较路径，但：
1. `session.header.cwd` 可能是相对路径
2. `workspace.path` 可能是规范化后的绝对路径
3. 即使都是绝对路径，也可能有 `/` vs 无 `/` 结尾的差异

**结果**：
- 如果路径格式不一致，会话无法匹配
- 导致 mobile workspace 的会话无法被列出
- 或者错误地匹配了其他 workspace 的会话

---

## 📊 验证方法

需要打印实际值：
```typescript
console.log(`[DEBUG] sessionCwd: ${sessionCwd}`)
console.log(`[DEBUG] ws.path: ${ws.path}`)
console.log(`[DEBUG] match: ${sessionCwd === ws.path}`)
```

---

## 💡 修复方向

### 方案 1：路径规范化
```typescript
const normalize = (p: string) => path.resolve(p).replace(/\/$/, '')
return normalize(sessionCwd) === normalize(ws.path)
```

### 方案 2：前缀匹配（不推荐）
```typescript
return sessionCwd?.startsWith(ws.path)
```

### 方案 3：回退到 workspace.sessionIds
如果 DSH 已修复 Bug，回退到使用官方 API

---

## 🎯 立即行动

1. ✅ 已发现关键缺陷
2. ⏳ 等待侦察组确认
3. ⏳ 启动紧急修复

---

**发现人**：香草少校（🌿）  
**优先级**：P0（立即修复）
