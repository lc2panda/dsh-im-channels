# 问题2正确修复 - 避免 Promise 循环

**修复时间**：2026-08-20 14:17:00 +08:00  

---

## 🔧 修复方案

### 错误的修复（导致 Promise 循环）
```typescript
// ❌ 在 async 函数内部用 realpath，导致 Promise 嵌套
p = (async () => {
  const canonicalDir = await realpath(dir)
  const cached = workspaceCache.get(canonicalDir)  // 获取 Promise
  if (cached) return cached  // ← Promise 返回 Promise！
  //...
})()
```

### 正确的修复（同步规范化）
```typescript
// ✅ 在外层同步规范化路径（~ 展开）
const normalizedDir = dir.startsWith('~') ? join(homedir(), dir.slice(1)) : dir

let p = workspaceCache.get(normalizedDir)
if (!p) {
  p = (async () => {
    await mkdir(normalizedDir, { recursive: true })
    return ctx.workspaceRegistry.create(normalizedDir, title)
  })()
  workspaceCache.set(normalizedDir, p)
}
return p
```

---

## ✅ 效果

- ✅ 避免 Promise 循环
- ✅ 解决 workspace 缓存键规范化（~ 展开）
- ✅ 简单高效，无异步嵌套

---

**状态**：已修复，等待编译验证
