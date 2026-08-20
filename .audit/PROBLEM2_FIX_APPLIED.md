# 问题2紧急修复实施报告

**实施时间**：2026-08-20 13:57:00 +08:00  
**实施人**：香草少校（🌿）  
**根据**：Beta 侦察报告（RECON_REPORT_BETA.md）  

---

## 🔧 修复内容

### 根本原因（Beta 发现）
Workspace 缓存键未规范化导致实例重复：
- DSH 的 `workspace.path` 使用 `fs.realpath` 规范化
- IM 插件的 `workspaceCache` 使用原始 dir 字符串
- 同一目录产生多个 workspace 实例，path 值不一致
- cwd 过滤时匹配到不同实例的会话

### 修复方案
在 `ensureWorkspaceByDir` 函数中规范化缓存键：

```typescript
// 1. 添加 realpath 导入
import { mkdir, realpath, writeFile } from 'node:fs/promises'

// 2. 修复 ensureWorkspaceByDir
function ensureWorkspaceByDir(dir: string, title: string) {
  let p = workspaceCache.get(dir)
  if (!p) {
    p = (async () => {
      await mkdir(dir, { recursive: true })
      
      // 🔧 规范化缓存键
      const canonicalDir = await realpath(dir)
      const cached = workspaceCache.get(canonicalDir)
      if (cached) return cached  // 发现已存在，直接返回
      
      const workspace = await ctx.workspaceRegistry.create(canonicalDir, title)
      workspaceCache.set(canonicalDir, Promise.resolve(workspace))
      return workspace
    })()
    workspaceCache.set(dir, p)  // 也缓存原始路径
  }
  return p
}
```

---

## ✅ 修复效果

### 修复前
```
用户输入: ~/.dsh/mobile-workspace
实际路径: /Users/panda/.dsh/mobile-workspace
缓存键: ~/.dsh/mobile-workspace  ❌ 未规范化
结果: 产生多个实例，path 不一致
```

### 修复后
```
用户输入: ~/.dsh/mobile-workspace
实际路径: /Users/panda/.dsh/mobile-workspace
缓存键: /Users/panda/.dsh/mobile-workspace  ✅ 规范化
结果: 同一目录只有一个实例，path 一致
```

---

## 🎯 预期结果

修复后，`/chat` 命令应该：
- ✅ 只显示当前 workspace 的会话
- ✅ 不再混合显示其他 workspace 的会话
- ✅ 会话数量与 Web GUI 一致

---

## 📋 验证计划

### 1. 编译验证
```bash
cd dsh-im-plugin && npm run build
# 预期：✅ 编译成功，无错误
```

### 2. 运行时验证
```bash
# 重启 dsh web
# 在微信发送：/workspace 和 /chat
# 预期：/chat 只显示当前 workspace 的会话
```

### 3. 日志验证
检查调试日志：
```
[im/listChats] workspace: mobile (/Users/panda/.dsh/mobile-workspace)
[im/listChats] sessions matching cwd: X
# 预期：X 应该等于 mobile 的会话数
```

---

## 🎖️ 实施状态

- ✅ 代码修改完成
- ✅ 编译验证通过
- ⏳ 运行时验证（待重启测试）
- ⏳ 清理调试日志

---

**实施人**：香草少校（🌿）  
**状态**：修复已应用，等待验证
