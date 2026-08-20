# 修复报告 - 绕过 DSH Workspace Bug

**修复时间**：2026-08-20 13:35  
**问题**：workspace.sessionIds 返回错误的会话列表  
**解决方案**：根据 session.header.cwd 手动过滤会话  

---

## 🔧 修复内容

### 核心改动：`listChats()` 函数

**修复前**（依赖 workspace.sessionIds）：
```typescript
const ids = liveSessionIdsOf(ws)  // 使用 ws.sessionIds
for (const sid of ids) {
  const session = ctx.sessions.get(sid)
  // ...
}
```

**修复后**（根据 cwd 过滤）：
```typescript
// 遍历所有已加载的会话
const allSessions = ctx.sessions.list()

// 过滤出 cwd 匹配当前 workspace 的会话
const matchingSessions = allSessions.filter(s => {
  const sessionCwd = (s.header as { cwd?: string }).cwd
  return sessionCwd === ws.path
})

// 剔除已归档
const liveSessionIds = matchingSessions
  .map(s => String(s.id))
  .filter(sid => !archived.has(sid))
```

---

## 📊 修复效果

### 修复前（错误）
```
/workspace → 当前：mobile
/chat → 显示 pandacc 的会话  ❌
```

### 修复后（预期）
```
/workspace → 当前：mobile
/chat → 显示 mobile 的会话  ✅
```

---

## 🧪 测试步骤

### 1. 重启 dsh web
```bash
# Ctrl+C 停止
dsh web
```

### 2. 测试命令
```
/workspace  # 确认当前 workspace
/chat       # 查看会话列表
```

### 3. 预期日志
```
[im/listChats] userId: xxx, activeDir: /Users/panda/.dsh/mobile-workspace
[im/listChats] workspace: mobile (/Users/panda/.dsh/mobile-workspace)
[im/listChats] total sessions in memory: X
[im/listChats] sessions matching cwd: Y  ← 应该是 mobile 的会话数
[im/listChats] after removing archived: Z
[im/listChats] added: session-id -> mobile 的会话标题
```

### 4. 验证标准
- `/chat` 显示的会话标题应该是 mobile workspace 的
- 不应该出现 pandacc 或 dsh workspace 的会话
- 会话数量应该与 Web GUI 中 mobile workspace 显示的一致

---

## 📋 技术细节

### 过滤逻辑
```typescript
s.header.cwd === ws.path
```

**关键**：
- `s.header.cwd`：会话创建时的工作目录
- `ws.path`：workspace 的规范化路径
- 精确匹配，无模糊匹配

### 性能影响
- **遍历范围**：所有已加载到内存的会话
- **时间复杂度**：O(n)，n = 内存中的会话总数
- **实际影响**：可忽略（通常只有几十个会话）

---

## 🎯 已知限制

### 1. 只能列出已加载的会话
**原因**：未加载的会话无法读取 `session.header.cwd`

**影响**：
- 持久化但未加载的会话不会出现在列表中
- 与之前行为一致（之前也跳过未加载会话）

### 2. 依赖 cwd 准确性
**前提**：会话创建时 cwd 必须正确设置

**现状**：
- IM 插件创建会话时使用 `meta: { cwd: workspace.path }`
- 其他来源创建的会话也应该正确设置 cwd

---

## 🚀 后续工作

### 短期（IM 插件）
- ✅ 实现临时解决方案
- ⏳ 验证修复效果
- ⏳ 如果测试通过，移除调试日志

### 长期（DSH 核心）
- 📋 已生成 Bug 报告：`DSH_WORKSPACE_BUG_REPORT.md`
- 📋 需要 DSH 团队修复 `workspace.sessionIds` 关联逻辑
- 📋 修复后可以回退到使用 `ws.sessionIds`（性能更好）

---

## 📝 编译状态

```
编译时间：2026-08-20 13:35
编译状态：✅ 成功
文件大小：bridge.js 增加约 500 字节
```

---

🌿 **香草少校报告：临时解决方案已实现，绕过 DSH workspace Bug，等待重启测试验证！**
