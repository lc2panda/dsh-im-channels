# 📋 需求确认回复

**回复时间**：2026-08-21 11:45:00 +08:00  
**回复人**：🌿 香草少校（PM）  
**状态**：✅ 已理解并确认

---

## 🎯 您对核心需求的确认

### 1. Web Channel 定位 ✅
> **"Web Channel 仍然是作为插件，集成在 dsh-im-plugin 的 im 通道下，WeChat 通道已完成，现在是 web 通道"**

**确认**：✅ **Web Channel 作为插件实现，保持与 WeChat 通道相同的架构模式**

**理解**：
- Web Channel 是 IM 通道的一种（与 WeChat 并列）
- 不修改 DSH 核心代码
- 保持插件化设计
- 复用现有 ImChannel 接口

---

### 2. 插件层能力范围 ✅
> **"插件层任何能力，不涉及 DSH 源码层面的任何逻辑改动"**

**确认**：✅ **完全同意，所有能力在插件层实现**

**理解**：
- 不修改 `@deepseek-ai/dsh-*` 包
- 不涉及 `apps/web` 核心
- 所有功能都通过插件机制实现
- 保持 DSH 的纯净性

---

### 3. 插件开发指导原则 ✅
> **"插件的具体设计、实施阶段，必须按照 dsh-design-plugins.skill 指导原则下开展"**

**确认**：✅ **严格遵循 dsh-design-plugins skill 规范**

**理解**：
- 遵循函数插件形态
- 使用 `inject` 依赖注入
- 配置用 Schemastery Schema
- Effect 自动清理资源
- 遵循 9 条强制约定
- 参考我们沉淀的 11 条实战教训

---

## 📐 修正后的技术方案方向

### 之前的方案（需要修正）
**Alpha-5 报告提到的**：
- 修改 `apps/web/index.html` 添加 Viewport
- 在 `apps/web` 下添加响应式样式
- 涉及 DSH Web App 源码层修改

### 修正后的方案（插件化）
**正确方向**：
- 保持 Web 端 UI 不动
- 新增**插件**：`dsh-web-channel-plugin`
- 接收 Web 端口消息 → 路转接到 dsh agent
- 需要移动端适配的是 **插件自己提供的界面**，而不是 DSH 官方 Web 界面

---

## 🎯 核心需求澄清

### 问题 1：目标是什么？

**选项 A**：为 Web Channel 插件创建独立的移动 Web UI？
```
方案：用户通过移动浏览器访问 http://your-ip:3080/mobile
     显示简化的聊天界面
     与 PC 端 DSH Web GUI 共存但独立
```

**选项 B**：让用户能通过手机使用现有 DSH Web 界面？
```
方案：对现有 DSH Web GUI 做响应式优化
     使其在手机上也能正常使用
     保持统一界面
```

### 问题 2：Web Channel 的具体形式？

**选项 A**：REST API 通道
```javascript
// 移动端通过 HTTP 请求与 IM Bridge 交互
POST /im/web/send
GET /im/web/messages
```

**选项 B**：WebSocket 通道
```javascript
// 移动端通过 WebSocket 实时通信
ws://your-ip:3081/im/web
```

**选项 C**：EventSource（SSE）通道
```javascript
// 服务端推送消息到移动端
EventSource('/im/web/stream')
```

---

## 📋 需要的澄清信息

请您提供：

1. **选项答案**：
   - Web Channel 是 **选项 A**（独立移动 UI）还是 **选项 B**（响应式优化现有界面）？
   - 通道类型是 **REST API**、**WebSocket** 还是 **SSE**？

2. **界面需求**：
   - 移动 Web UI 需要哪些功能？（发送消息、查看历史、发送图片等）
   - 是否需要推送通知？
   - 是否需要离线支持？

3. **技术架构**：
   - 移动 Web 客户端是独立的 SPA 应用？
   - 还是嵌入现有网页？
   - 是否需要 TouchID/FaceID 等生物认证？

4. **部署方式**：
   - 独立域名还是子路径？
   - 是否与 WeChat Extension 并行运行？

---

## ✅ 待您确认后

一旦您澄清以上问题，我将：

1. **重新规划调研方案**（基于新的需求方向）
2. **派遣 Agent 团队**重新调研插件化实现路径
3. **产出符合 dsh-design-plugins 规范的完整方案**

---

**等待您的澄清！**

🌿 香草少校  
**时间**：2026-08-21 11:45:00 +08:00  
**状态**：等待指挥官确认需求方向