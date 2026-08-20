# 问题1初步分析 - PM 快速调查

**调查时间**：2026-08-20 14:20:00 +08:00  

---

## ✅ 已确认的事实

### 1. workspace.attachSession 确实被调用 ✅
```typescript
// L153
await workspace.attachSession(sid)
```

### 2. 会话创建流程完整 ✅
```typescript
// L162-173 三级回退
try {
  agent = await tryCreate(sessionId)  // 创建并 attach
} catch {
  try {
    agent = await tryResume(sessionId)  // 复起
  } catch {
    agent = await tryCreate(freshId)  // 新 nonce，创建并 attach
  }
}
```

---

## 🔍 可能的问题

### 假设1：sessionId 格式问题
```typescript
// L24
function sessionIdOf(channel, userId, workspacePath, nonce?) {
  return SessionId(nonce 
    ? `${channel}:${userId}:${workspacePath}@n${nonce}` 
    : `${channel}:${userId}:${workspacePath}`)
}
```

**问题**：
- sessionId 包含完整的 workspacePath（如 `/Users/panda/.dsh/mobile-workspace`）
- 非常长，格式特殊
- Web 端可能不识别或过滤掉

### 假设2：cwd 设置问题
```typescript
// L149
meta: { cwd: workspace.path, agentPreset: presetId }
```

**如果 workspace.path 不正确**：
- cwd 过滤时匹配不上
- Web 端显示的是当前 workspace 的会话
- IM 会话的 cwd 可能不匹配

### 假设3：Web 端过滤逻辑
- Web 端可能只显示"正常"格式的 sessionId
- IM 特殊格式的会话被过滤

---

## ⏳ 等待 Theta 完整分析

Theta 工程师正在深入调查...

---

**调查人**：香草少校（🌿）  
**状态**：初步分析，等待 Theta
