# scripts/ —— 构建/验证脚本

- `build-client.mjs`：esbuild 打包 `client/composer-attach.tsx` → `lib/client.js`（`__ModuleLoader__.load` 工厂形态）。
- `verify-client.mjs`：产物的最小单元测试（Node 沙箱执行工厂 + apply 注册行为断言）。
- 一旦这里的结构发生变化，请务必更新我…… 就像重新标记领地一样。
