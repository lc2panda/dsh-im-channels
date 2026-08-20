# 🎯 问题2根因确认 - 日志分析

**分析时间**：2026-08-20 14:40:00 +08:00  

---

## 📊 日志分析

### workspace.sessionIds：13 个
```
workspace.sessionIds.length: 13
```

### archived 过滤：-6 个
```
archived.size: 23
归档列表包含 6 个在 workspace.sessionIds 中的：
- session-321f8652... ✓
- session-caf1fa9a... ✓
- session-c6536279... ✓
- wechat-o9cq800... ✓
- wechat:.../mobile-workspace ✓
- wechat:.../mobile-workspace@n1787149895509 ✓
```

### liveSessionIds：7 个 ✅
```
liveSessionIds.length: 7
```
**正确！Web 端显示 7 个，liveSessionIds 也是 7 个！**

---

## 🚨 问题根因

### ctx.sessions.get() 返回 undefined

**7 个 liveSessionIds 中，4 个未加载到内存**：
```
✅ added: wechat:...:mobile-workspace
❌ skipped: session-ecbd6cb9-b545-4dff...
❌ skipped: wechat:...@n1787193390559
✅ added: wechat:...@n1787191861781
❌ skipped: session-054713f8-608d-47ef...
❌ skipped: session-7c3cbe42-4a19-4744...
✅ added: session-03d6305c-477d-4a86...
```

**结果**：只有 3 个被添加！

---

## 💡 根本原因

**`ctx.sessions.get(sessionId)` 返回 undefined！**

可能原因：
1. 这些会话在 workspace.sessionIds 中
2. 但没有被加载到内存（`ctx.sessions.list()` 中没有）
3. DSH 可能只加载了最近活跃的会话
4. 或者这些是持久化会话但未 resume

---

## 🔧 修复方案

### 方案1：只显示已加载的会话（当前逻辑）
**问题**：Web 端显示 7 个，/chat 只显示 3 个（不一致）

### 方案2：尝试 resume 未加载的会话 ⭐
```typescript
for (const sid of liveSessionIds) {
  let session = ctx.sessions.get(sessionId)
  
  // 如果未加载，尝试 resume
  if (!session) {
    try {
      await ctx.agents.resume({ resumeSessionId: sessionId })
      session = ctx.sessions.get(sessionId)
    } catch {
      // resume 失败，跳过
      continue
    }
  }
  
  rows.push({...})
}
```

### 方案3：不过滤（显示全部，包括未加载的）
```typescript
// 即使未加载也显示
rows.push({
  id: sid,
  title: sid, // 无法获取真实 title
  events: 0,
  live: false,
  bound: false,
})
```

---

## 🎯 推荐方案

**方案2（尝试 resume）**

理由：
1. Web 端能显示这些会话，说明它们是有效的
2. 只是未加载到内存
3. resume 一下就能获取到 session 对象
4. 保持与 Web 端一致

---

**分析人**：香草少校（🌿）  
**结论**：根因明确，立即实施方案2
