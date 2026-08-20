# 🚨 紧急回滚报告

**回滚时间**：2026-08-20 14:15:00 +08:00  
**执行人**：香草少校（🌿）  

---

## ❌ 问题确认

### 指挥官报告
1. **问题1未真正修复**："收到消息..."是掩耳盗铃，Web 端仍然没有新建对话
2. **引入严重 Bug**：`Chaining cycle detected for promise #<Promise>`
3. **所有消息失败**：无论发送什么都报错

### 错误堆栈
```
at file:///Users/panda/Desktop/dsh/dsh-im-plugin/dist/bridge.js:48:21
at async file:///Users/panda/Desktop/dsh/dsh-im-plugin/dist/bridge.js:94:31
at async ensureAgent (file:///Users/panda/Desktop/dsh/dsh-im-plugin/dist/bridge.js:135:20)
```

**L94**：正是 `ensureWorkspaceByDir` 中的 `const canonicalDir = await realpath(dir)`！

---

## 🔍 根本原因分析

### Promise 循环依赖
```typescript
// 问题2的修复代码（L88-104）
p = (async () => {
  await mkdir(dir, { recursive: true })
  const canonicalDir = await realpath(dir)
  const cached = workspaceCache.get(canonicalDir)  // ← 获取 Promise
  if (cached) return cached  // ← 返回 Promise
  
  const workspace = await ctx.workspaceRegistry.create(canonicalDir, title)
  workspaceCache.set(canonicalDir, Promise.resolve(workspace))  // ← 存 Promise
  return workspace
})()
workspaceCache.set(dir, p)  // ← 存 Promise
```

**问题**：
1. `workspaceCache` 存的是 **Promise**
2. `cached` 获取的也是 **Promise**
3. `return cached` 返回 Promise
4. 外层 `p` 又是 Promise
5. **Promise 嵌套 Promise → 循环依赖！**

---

## ✅ 回滚操作

```bash
git reset --hard d7d0612  # 回滚到问题2修复前
```

**当前状态**：
- ✅ 回滚完成
- ✅ 编译通过
- ⚠️ 问题2修复也被回滚了（需要重新修复）

---

## 📋 下一步行动

### 立即行动
1. ⏳ 正确修复问题2（避免 Promise 循环）
2. ⏳ 正确定位问题1根因（为什么 Web 端不显示）
3. ⏳ 实施正确修复
4. ⏳ 测试验证

---

**执行人**：香草少校（🌿）  
**状态**：已回滚，准备重新修复
