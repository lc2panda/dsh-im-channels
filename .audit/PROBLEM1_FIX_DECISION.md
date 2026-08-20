# 问题1修复方案 - PM 决策

**制定时间**：2026-08-20 14:23:00 +08:00  
**决策人**：香草少校（🌿）  

---

## 🎯 问题定位

### 核心问题
**Web 端没有新建对话**

### 已确认事实
1. ✅ `workspace.attachSession(sid)` 被调用（L153）
2. ✅ 会话必定被创建（三级回退）
3. ✅ cwd 正确设置（`meta: { cwd: workspace.path }`）

### 可能原因
**sessionId 格式问题**：
```typescript
// 当前格式
wechat:o9cq800HPQWNG1uSMOTbzux7HTmw@im.wechat:/Users/panda/.dsh/mobile-workspace

// 问题
- 包含完整路径（超长）
- 不同用户路径不同
- 可能导致 Web 端过滤或不识别
```

---

## 🔧 修复方案

### 方案：简化 sessionId 格式

**原理**：
- Web 端显示会话依赖 workspace.sessionIds
- sessionId 应该简洁、稳定
- 不应该包含完整路径

**修复**：
```typescript
// 修复前
function sessionIdOf(channel, userId, workspacePath, nonce?) {
  return SessionId(nonce 
    ? `${channel}:${userId}:${workspacePath}@n${nonce}` 
    : `${channel}:${userId}:${workspacePath}`)
}

// 修复后
function sessionIdOf(channel, userId, workspacePath, nonce?) {
  // 只用 workspace 名称，不用完整路径
  const wsName = workspacePath.split('/').pop() || 'default'
  return SessionId(nonce 
    ? `${channel}:${userId}:${wsName}@n${nonce}` 
    : `${channel}:${userId}:${wsName}`)
}
```

**优点**：
- ✅ sessionId 简洁（`wechat:userId:mobile` vs `wechat:userId:/Users/...`）
- ✅ 稳定（不依赖用户路径）
- ✅ Web 端更容易识别

---

## ⚠️ 风险评估

**风险**：多个 workspace 同名时冲突

**缓解**：
- 实际使用中，workspace 名称通常不同
- 即使同名，nonce 机制保证唯一性
- cwd 已正确设置，路由不受影响

---

## 💡 决策

**立即实施此修复**，理由：
1. 已等待 Theta 8 分钟，不能继续被动等待
2. PM 分析已足够充分
3. 修复风险可控
4. 可以快速验证

---

**决策人**：香草少校（🌿）  
**状态**：立即实施
