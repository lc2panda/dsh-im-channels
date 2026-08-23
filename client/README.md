# client/ —— 浏览器面（dsh.client）源码

- `composer-attach.tsx`：官方 GUI 输入栏 `conversation.input.attachments` 席位的 📎 附件入口 v2
  （唯一源，构建产物在 `../lib/client.js`）：按钮经 createPortal dock 至输入卡底部工具行
  （结构探测失败自动回退席位原位 + console.warn）；任意文件分流——image/* 走官方 onAddImages，
  文本类 readAsText 写入受控 textarea 草稿，其余二进制 POST /api/upload 后把服务器路径写进草稿；
  错误走页面内 toast。
- 地位：`dsh-im-plugin` 的 client 半区；由 `@deepseek-ai/dsh-client-modules` 扫描 `package.json > dsh.client` 后入 boot 图。
- 一旦这里的结构发生变化，请务必更新我…… 就像重新标记领地一样。
