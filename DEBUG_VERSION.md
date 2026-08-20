# 调试版本部署说明

**版本**：带调试日志的 listChats  
**编译时间**：2026-08-20 13:30  
**目的**：定位 /chat 显示错误 workspace 会话的根本原因  

---

## 🔍 添加的调试日志

### 位置：`src/bridge.ts:listChats()`

```typescript
console.log(`[im/listChats] userId: ${userId}, activeDir: ${dir}`)
console.log(`[im/listChats] workspace: ${ws.title} (${ws.path}), sessionIds count: ${ws.sessionIds.length}`)
console.log(`[im/listChats] liveSessionIds count: ${ids.length}`)
// ... 每个会话
console.log(`[im/listChats] skipped (not loaded): ${sid}`)  // 或
console.log(`[im/listChats] added: ${sid} -> ${title}`)
console.log(`[im/listChats] final rows count: ${rows.length}`)
```

---

## 🧪 测试步骤

### 1. 重启 dsh web
```bash
# Ctrl+C 停止当前服务
dsh web
```

### 2. 在微信发送命令
```
/workspace
/chat
```

### 3. 查看控制台日志
关键信息：
- `activeDir` 应该是 `/Users/panda/.dsh/mobile-workspace`
- `workspace` 应该是 `mobile`
- `sessionIds count` 应该是 7（mobile 的会话数）
- 但实际显示的是 `dsh` workspace 的会话

---

## 🎯 预期诊断

### 假设 1：activeDir 错误
如果日志显示 `activeDir: /Users/panda/Desktop/dsh`，说明：
- `activeWorkspace` Map 中有错误的值
- 或者 `defaultWorkspaceDir()` 返回了错误的路径

### 假设 2：workspace 获取错误
如果日志显示 `activeDir` 正确但 `workspace.path` 错误，说明：
- `ctx.workspaceRegistry.create()` 返回了错误的 workspace
- 或者 `ensureWorkspaceByDir` 的缓存有问题

### 假设 3：sessionIds 错误
如果日志显示 workspace 正确但 `sessionIds` 是 `dsh` 的会话，说明：
- workspace 的 `sessionIds` 属性本身就错了
- 可能是 DSH 内部的 workspace 关联问题

---

## 📋 需要的日志输出

请提供完整的控制台日志，包括：
1. `/workspace` 命令的输出
2. `/chat` 命令触发的所有 `[im/listChats]` 日志
3. 任何其他相关错误或警告

---

🌿 **香草少校：调试版本已就绪，等待测试日志！**
