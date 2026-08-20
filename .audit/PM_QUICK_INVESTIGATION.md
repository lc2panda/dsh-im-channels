# PM 快速技术调查 - Round 2

**调查时间**：2026-08-20 13:50:00 +08:00  
**目的**：在等待侦察组的同时，PM 快速掌握核心代码逻辑  

---

## 🔍 ensureAgent 函数分析

### 位置
`src/bridge.ts:125-182`

### 核心逻辑
```typescript
async function ensureAgent(channel, userId) {
  const dir = activeDirOf(channel.name, userId)  // 获取激活的workspace目录
  const nonce = chatNonce.get(ukeyOf(channel, userId))  // 获取会话索引
  const sessionId = sessionIdOf(channel, userId, dir, nonce)  // 生成sessionId
  
  // 如果已存在，直接返回
  if (ctx.agents.get(sessionId)) return existing
  
  // 三级回退机制
  try {
    agent = await tryCreate(sessionId)  // 1. 尝试创建新会话
  } catch {
    try {
      agent = await tryResume(sessionId)  // 2. 尝试恢复旧会话
    } catch {
      // 3. 分配新nonce，创建全新会话
      const freshNonce = Date.now()
      chatNonce.set(ukeyOf(channel.name, userId), freshNonce)
      const freshId = sessionIdOf(channel, userId, dir, freshNonce)
      agent = await tryCreate(freshId)
    }
  }
  
  return agent
}
```

### 关键发现
1. ✅ **三级回退**：create → resume → 新nonce（逻辑正确）
2. ✅ **workspace.attachSession**：在 tryCreate 中调用（L148）
3. ✅ **cwd 设置**：`meta: { cwd: workspace.path }`（L144）
4. ⚠️ **问题点**：如果三级回退都失败呢？没有兜底！

### 潜在问题
- 如果 `tryCreate(freshId)` 也失败，会直接抛异常
- 异常会被 `ingest` 函数的 catch 捕获并发送错误消息
- 但用户可能看到"消息处理失败"而不是"无响应"

---

## 🔍 listChats 函数分析

### 位置
`src/bridge.ts:373-432` (待确认)

### 当前实现（已修改版）
根据之前的修改，应该是：
- 遍历 `ctx.sessions.list()` 获取所有会话
- 过滤 `session.header.cwd === workspace.path`
- 剔除已归档

### 潜在问题
- 如果 `session.header.cwd` 不一致怎么办？
- 如果有的会话没有 cwd 字段？
- 路径比较是否需要规范化？

---

## 💡 初步判断

### 问题1：首次启动无响应
**可能原因**：
1. `tryCreate` 失败但异常被吞掉
2. `dispatch` 函数有问题
3. Web 端过滤掉了 IM 创建的会话

**需要验证**：
- 实际错误日志是什么？
- `dispatch` 是否被调用？
- 会话是否真的被创建？

### 问题2：workspace 错乱
**可能原因**：
1. `session.header.cwd` 的值不准确
2. 路径规范化不一致（realpath）
3. 有的会话缺少 cwd 字段

**需要验证**：
- 实际 cwd 值是什么？
- workspace.path 是什么？
- 为什么会混合显示？

---

## ⏭️ 下一步

等待侦察组交付详细报告，然后：
1. 对比我的初步判断
2. 确认根本原因
3. 设计精确的修复方案

---

**调查人**：香草少校（🌿）  
**状态**：初步判断完成，等待侦察组验证
