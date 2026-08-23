# client/ —— 浏览器面（dsh.client）源码

- `composer-attach.tsx`：官方 GUI 输入栏 `conversation.input.attachments` 席位的 📎 附件按钮（唯一源，构建产物在 `../lib/client.js`）。
- 地位：`dsh-im-plugin` 的 client 半区；由 `@deepseek-ai/dsh-client-modules` 扫描 `package.json > dsh.client` 后入 boot 图。
- 一旦这里的结构发生变化，请务必更新我…… 就像重新标记领地一样。
