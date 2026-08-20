# 编译确认 - 调试版本

**编译时间**：2026-08-20 13:27  
**状态**：✅ 成功  
**Symlink**：✅ 已同步  

---

## ✅ 验证结果

### 源文件
```
-rw-r--r-- 1 panda staff 25132 Aug 20 13:27 dsh-im-plugin/dist/bridge.js
```

### Symlink 目标
```
-rw-r--r-- 1 panda staff 25132 Aug 20 13:27 ~/.dsh/profiles/web/node_modules/dsh-im-plugin/dist/bridge.js
```

### 调试日志
- ✅ 包含 6 条 `console.log` 调试语句
- ✅ 已验证存在 `[im/listChats] userId: ...` 日志

---

## 🚀 重启测试

**现在可以重启 dsh web 进行测试**：

```bash
# Ctrl+C 停止
# 重新启动
dsh web
```

### 测试命令
```
/workspace
/chat
```

### 预期日志输出
控制台应该显示：
```
[im/listChats] userId: xxx, activeDir: /path/to/workspace
[im/listChats] workspace: mobile (/Users/panda/.dsh/mobile-workspace), sessionIds count: 7
[im/listChats] liveSessionIds count: 7
[im/listChats] added: session-id -> title
...
[im/listChats] final rows count: X
```

---

🌿 **香草少校确认：调试版本已正确编译并同步，等待重启测试！**
