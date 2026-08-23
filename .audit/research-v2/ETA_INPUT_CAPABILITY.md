# 输入栏能力考证报告（Eta-2）

> 任务书：香草少校（PM）签发｜性质：只读源码考证｜接替中断的 Eta（零落盘）
> 状态：**考证进行中，边考证边分段写入**

## 0. 时间基准与考证环境

| 项目 | 值 |
| --- | --- |
| 校验时间（本机 date） | 2026-08-23 15:02:15 +0800 |
| 考证对象版本 | 官方 dsh 本机安装树 `/opt/homebrew/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/` |
| 方法 | 只读 grep/read，全部结论锚定 `文件:行号` + 原文引用 |
| 铁律遵守 | 未修改任何被考对象；仅写入本报告 |

### 0.1 任务书主目标包不存在（重要更正）

任务书指定主目标 `@deepseek-ai/dsh-client-ui-input/lib/client.js` —— **该包不存在**：

```bash
$ ls .../@deepseek-ai/ | grep -iE "input|composer|conversation"
dsh-client-ui-input-trigger   # 输入触发器（斜杠命令联想），非输入栏本体
dsh-client-ui-conversation    # 会话 UI：含 InputBar 组件本体（本次实际主目标）
dsh-client-ui-attachment      # 附件 UI 包（辅助目标）
```

实测定位：输入栏组件 `InputBar` 定义于
`@deepseek-ai/dsh-client-ui-conversation/lib/client.js:3560`
（`function InputBar({ useSession, useInput, inputActions, keyboard, addImages, removeImage, draftImages, resolveSubmitMode, toggleCommandMenu, st...`）。

---

## 【分段一】Q2 语音输入：官方全链路**不存在**（结论先行）

### 证据链（三向检索均空）

1. **全官方包源码检索录音/转写关键词——零命中**：

```bash
grep -rn -iE "MediaRecorder|getUserMedia|speech-to-text|transcrib" --include="*.js" \
  /opt/homebrew/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/
# 结果：空（无任何输出）
grep -n -iE "audio|transcri|MediaRecorder|getUserMedia" dsh-client-connection/lib/client.js
# 结果：空
grep -n -iE "audio|transcri|voice|record" dsh-client-ui-attachment/lib/client.js
# 结果：空
```

2. **图标集无麦克风图标**：前端构建产物
`dsh-web-frontend/dist/assets/index-ClqxG24t.js:93` 的 UI Kit 图标导出表完整罗列了全部图标
（IconAgentPreset/IconApi/…/IconSend/IconSettings/…），**逐项检查无任何 Microphone/Voice/Audio 类图标**；
最接近的只有 `IconEnhanceOutline16`、`IconThinkOutline16` 等，均非录音语义。

3. **连接层 RPC 无 transcribe/voice 通道**：`dsh-client-connection/lib/client.js`（10252 行）
   grep `audio|transcri|record` 仅命中无关词（"unrecorded values" 等统计文案，见
   `dsh-client-ui-conversation/lib/types/client/chat/turn-metrics.d.ts:9`）。

### 判定

**Q2 结论：🎤 按钮在官方 0.1.1-rc.2 中不存在；录音 API、音频编码、转写 RPC、依赖服务四层均为零实现。
语音输入属于路径 C（插件层全新增），且无法复用任何官方前端代码，只能新增。**

---

## 【分段二】Q1 附件按钮：**按钮不存在**；官方仅有 粘贴/拖拽 两个隐形入口

### 1.1 输入栏工具行完整清点（InputBar 渲染原文）

`dsh-client-ui-conversation/lib/client.js:4066-4097` —— 底部工具行全部内容：

```js
4066:  (0, react_jsx_runtime.jsxs)("div", {
4067:      className: InputBar_module_css_default.row,
4068:      children: [(0, react_jsx_runtime.jsxs)("div", {
4069:          className: InputBar_module_css_default.tools,
4070:          children: [
4071:              (0, react_jsx_runtime.jsx)(Tooltip, { label: t("input.commands"), ...
4075:                  (0, react_jsx_runtime.jsx)("button", {
4077:                      className: InputBar_module_css_default.add,
4078:                      "aria-label": t("input.commands"),
4083:                      onClick: onToggleCommandMenu,
4084:                      children: IconPlusOutline16   // ← demo 图里的「＋」= 斜杠命令菜单，不是附件！
...
4089:          children: [accessSelect, renderSlot("conversation.input.plan", { locked })]
4091:          leftItems                                    // ← 席位插槽 conversation.input.left
4093:  ...trailing: [rightItems, renderSlot("conversation.input.model", ...),
4098:            ContextMeter, stop 按钮(4102-4128), 发送按钮(4129-…)]
```

**结论**：工具行 = `＋`(命令菜单, 4075-4086) + 权限选择 + 计划插槽(4089) + `leftItems`(4091) ‖ `rightItems` + 模型插槽(4097) + 上下文环(4098) + 停止/发送(4102-4152)。**没有 📎 按钮、没有 🎤 按钮**。
demo 图中的「＋」被证实为 `t("input.commands")` 斜杠命令菜单按钮（4072/4078），与附件无关。

### 1.2 Paperclip 图标存在但零使用（易误判点）

```bash
$ grep -c "IconPaperclip" dsh-web-frontend/dist/assets/*.js
assets/index-ClqxG24t.js: 1    # 仅出现在 UI Kit 图标导出表(:93)，无任何组件引用
```

图标库备了货（`IconPaperclipOutline16`，index-ClqxG24t.js:93 导出表），但整个 SPA 无一组件消费它——**这是"看起来应该有、实际没做"的直接证据**。

### 1.3 官方附件真实入口（两条，均不适合手机）

**入口 A —— 粘贴**（`dsh-client-ui-conversation/lib/client.js:3823-3852`）：

```js
3823: const onPaste = (e) => {
3826:     const files = Array.from(e.clipboardData.items).filter((item) => item.kind === "file")...
3827:     if (files.length > 0) intakeImages(files);
```

**入口 B —— 整页拖拽**（`dsh-client-ui-attachment/lib/client.js:563-573`，ComposerAttachments 的 document 级监听）：

```js
563: const onDrop = (event) => {
565:     const dataTransfer = fileTransfer(event);
566:     if (dataTransfer === null) return;
568:     if (canAcceptDrop) onAddImages([...dataTransfer.files]);
570: document.addEventListener("dragenter", onDragEnter);
573: document.addEventListener("drop", onDrop);
```

**全包检索 `<input type="file">`/file-picker：零命中**（grep `type="file"|accept=` 仅命中无关项）。即：**官方从未实现"点击按钮→系统文件选择器"这条路**。手机上既无拖拽、粘贴文件又不可靠 ⇒ 移动端实际上没有任何可用附件入口。

### 1.4 点击后的上传链路（若入口打通，数据怎么走）

无 HTTP 上传。**图片以 base64 内联进 `session.prompt` RPC**：

```
[入口] paste(3827)/drop(ui-attachment:568)
  → intakeImages(files)            conversation/client.js:3841  （imageLimits 四重校验：类型/张数/单文件/总量）
  → addImages(files)               conversation/client.js:10108（inject 提供）
  → createDraftImages(files)       conversation/client.js:147   （浏览器本地草稿 + URL.createObjectURL 预览）
  → [发送] inputActions.submit()   conversation/client.js:974/1084
  → sink(session,text,imageIds,…)  conversation/client.js:1577 → sendSession(131)
  → serializeImages → encodeImage  conversation/client.js:284-297（base64 化）
  → session.prompt(content,mode)   conversation/client.js:138
  → callUnary("session.prompt")    dsh-client-connection/lib/client.js:6290
  → 历史回读 readAttachment        dsh-client-runtime/lib/client.js:7263 → api.sessions.attachment(connection:6290 邻位)
```

草稿释放纪律：发送成功才释放（`sendSession:139 releaseDraftImages`）；会话作用域销毁时兜底清理（1520-1535 `actx.effect` + `releaseDraftImage`）。

### 1.5 服务器侧附件持久化与授权回读

连接层 fixture 镜像了核心契约（`dsh-client-connection/lib/client.js:9330-9346`）：prompt 的 `{type:"image",mediaType,data}` 被转成持久块
`{type:"image", attachment:{attachmentId, mediaType, bytes, width, height, name?}}`；
回读走 `attachment` RPC 且校验**本会话引用过该附件**才放行（9391-9403，错误码 `ATTACHMENT_NOT_FOUND`/`ATTACHMENT_NOT_REFERENCED`）。

---

## 【分段三】Q3 窄屏可见性：两钮**非隐藏，而是根本不存在**；现有工具行无任何宽度响应式

### 3.1 构建产物 CSS 无宽度媒体查询

```bash
$ grep -o "@media[^{]*" dsh-web-frontend/dist/assets/index-C6eRlFa6.css | sort | uniq -c
2 @media(prefers-reduced-motion:reduce)     # 全部媒体查询仅此一种（另有源码内 hover/reduced-motion）
```

`dsh-client-ui-conversation/lib/client.js` 内嵌 CSS 的 @media 同样只有 `(hover:hover)`、`(prefers-reduced-motion:*)`（grep 计 6 处，无一条宽度条件）。⇒ **不存在"<1024px 隐藏某按钮"的 CSS 规则**。

### 3.2 JS 侧 narrow 判定只管侧栏，不管工具栏

`dsh-client-ui-layout/lib/client.js`：

```js
13:  const SIDEBAR_AUTO_COLLAPSE = 1024;
190: const narrow = viewport < SIDEBAR_AUTO_COLLAPSE;
192: (0, react.useEffect)(() => { actions.setNarrow(narrow); }, [actions, narrow]);
194: const sidebarCollapsed = narrow ? !panels.narrowExpanded : panels.sidebar === 0;
```

`narrow` 唯一消费者是侧栏折叠（194 行）；composer 工具行组件未读取任何 narrow/viewport 状态。⇒ **Q3 判定：两钮在窄屏"不可见"是因为它们在任何宽度都不存在；现有工具行各钮（＋/权限/计划/模型/上下文环/停止/发送）在窄屏全部照常渲染，功能不受限。**

### 3.3 附注：官方插槽清单文档的一处陈旧描述

runner 内嵌插槽清单对 `conversation.input.left` 的描述写作 "after the resident chrome (access mode, plan, **attach**)"（`dsh-cordis-client-runner/lib/client.js:2601-2605`）——提到了 attach 属于驻留 chrome；但当前构建的 InputBar 源码中并无 attach 按钮（见 1.1 清点）。判定为**文档领先/滞后于实现的措辞残留**，以源码为准：无此按钮。这也反向印证官方规划中该位置本就预留给附件入口。

---

## 【分段四】Q4 消息组装数据形态：wire 层只有 text/image 两类块

### 4.1 发送线格式（session.prompt payload，唯一权威）

`dsh-client-connection/lib/client.js:5388-5412`：

```js
5388: /** ContentBlock passthrough: core is merge-extensible — the type discriminant envelope is strict, the rest stays wide. */
5389: const contentBlockSchema = looseObject({ type: string() });
5391: const imageMediaTypeSchema = union(["image/png","image/jpeg","image/webp","image/gif"]);  // :5392-5395
5398: const promptContentPartSchema = discriminatedUnion("type", [
5399:     object({ type: literal("text"), text: string() }),
5401:     object({ type: literal("image"), mediaType: imageMediaTypeSchema, data: string(), name: string().optional() })
5406: ]);
5407: object({
5408:     sessionId: sessionIdSchema,
5409:     mode: union([literal("queue"), literal("steer")]),
5410:     content: array(promptContentPartSchema),
5411:     clientTimeZone: string().optional()
5412: });
```

**关键事实**：
- 注释原文自认「Prompt wire content is intentionally narrower than merge-extensible durable core content」（5397）——持久核心可扩展任意 ContentBlock，但**发送线只收 `text` 与 `image` 两种 part**。`audio`/`file`/`video` 块在 wire 层会被 schema 拒绝。
- 图片四元组限制 png/jpeg/webp/gif（5391-5396；前端同款白名单 `imageMediaType()`，conversation:299-306）。
- `data` 是裸 base64（无 data: 前缀；编码实现 `bytesToBase64` conversation:308-313 用 `btoa`）。
- 客户端组装顺序 = 先图片后文本（conversation:134 `[...images, ...text?[{type:"text",text}]:[]]`）。

### 4.2 外部模拟"带附件消息"的最小结构

**走 RPC（推荐，等价官方输入栏产物）**：

```jsonc
// callUnary("session.prompt", …) 的 payload
{
  "sessionId": "<会话id>",
  "mode": "queue",                      // 或 "steer"
  "content": [
    { "type": "image", "mediaType": "image/png", "data": "<base64>", "name": "shot.png" },
    { "type": "text",  "text": "看这张图…" }
  ],
  "clientTimeZone": "Asia/Shanghai"     // 可选
}
```

**持久层形态（历史消息里的样子，fixture 镜像核心行为，connection:9330-9346）**：图片 part 入库后被替换为

```jsonc
{ "type": "image",
  "attachment": { "attachmentId": "<opaque>", "mediaType": "image/png",
                  "bytes": 12345, "width": 160, "height": 90, "name": "shot.png" } }
```

回读经 `api.sessions.attachment({sessionId, attachmentId})`（runtime:7263 → connection fixture 9391-9403），带"必须被本会话引用过"的授权校验。

### 4.3 与 im-bridge ImAttachment 的对接含义

bridge 侧 `ImAttachment(image/file/video/voice)` 若要喂给官方会话：**image 可无损直转**（下载字节→base64→image part）；file/video/voice **无法作为内容块进入 prompt wire**，只能：① 由插件在文本里给引用/摘要；② 或插件自建存储+工具让 agent 按需取用。此结论直接约束 Q5 设计。

---

## 【分段五】Q5 三路径评级与最小设计骨架

### 5.1 评级

| 路径 | 判定 | 依据 |
| --- | --- | --- |
| **A 官方已可用仅需显示解锁** | ❌ 不成立 | 无按钮可"解锁"：Paperclip 图标零使用（1.2）、i18n 无任何 add/attach 键（grep `"image.*"` 全集 25 键中无 `image.add`）、InputBar 无文件选择器代码 |
| **B 按钮存在但依赖服务需网关修正** | ❌ 不成立 | 按钮不存在，非服务侧问题；图片链路 paste/drop→prompt→attachment RPC 全通且带完整限额校验（3841-3858） |
| **C 官方无此能力需插件层新增** | ✅ 成立（两个子级） | **C-lite·附件**：能力链路全通，缺的只是"点击入口"，复用 `onAddImages` 官方回调即可，成本低；**C-full·语音**：前端录音/网关转写/线格式三层全部为零（分段一），全新增 |

### 5.2 C-lite 最小设计骨架（附件按钮，纯客户端插件）

**扩展席位选择**（runner 内嵌插槽清单，`dsh-cordis-client-runner/lib/client.js:2524-2560`）：

首选 `conversation.input.attachments`（kind single, scope session-maybe）：owner props 直接给了
`attachments / canAcceptDrop / onAddImages(files) / onRemoveImage(id) / dropLimits`
（ComposerAttachmentsOwnerProps 原文见 runner 清单 ownerProps 字段）——**这是唯一能拿到"文件→草稿"官方回调的席位**。
备选 `conversation.input.left/right`（kind list，InputZone={session,input}），但拿不到 onAddImages，需自行触达 conversation 服务，绕开官方校验路径，不推荐。

```ts
// dsh-im-plugin/src/web-composer-buttons.ts —— 骨架示意
import type { Context } from '@deepseek-ai/cordis'

export const inject = ['slots']            // 红线2：依赖必须声明

export function apply(ctx: Context) {
  ctx.slots.inject('conversation.input.attachments', () => ctx.slots.register(
    { name: 'conversation.input.attachments', locale: 'conversation' },
    ComposerAttachmentsPlus,               // 包装默认实现：保留拖拽/缩略栏/灯箱，顶部加 📎 按钮
  ))
}
// 组件内：<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden
//          onChange={(e)=>{ onAddImages([...e.target.files]); e.currentTarget.value='' }} />
// 校验不必自做：onAddImages 即官方 intakeImages 链（conversation:10108→147→3841 四重限额）
```

清理点：无需手工 effect——slots 注册是 effect 自动清理（技能红线5）；组件内若自建 objectURL 才需在 unmount revoke（官方范式 conversation:100-107、314-316）。

### 5.3 C-full 最小设计骨架（语音按钮，客户端+网关两侧）

**Config schema**（Schemastery，红线3/4）：

```ts
export interface Config {
  voice: Schema<{
    enabled: boolean                       // 总开关，默认 false
    maxDurationSeconds: number             // 录音上限，默认 60
    mimeHint: string                       // 'audio/webm;codecs=opus'（iOS Safari 需回退 audio/mp4）
    asrEndpoint: string                    // 转写服务 URL（网关代理，避免密钥下发浏览器）
    asrModel: string                       // 转写模型名
  }>
}
export const Config: Schema<Config> = Schema.object({
  voice: Schema.object({
    enabled: Schema.boolean().default(false),
    maxDurationSeconds: Schema.number().default(60).min(5).max(300),
    mimeHint: Schema.string().default('audio/webm;codecs=opus'),
    asrEndpoint: Schema.string(),          // required：缺失则 apply 时响亮失败（红线9）
    asrModel: Schema.string(),
  })
})
```

**inject 声明**：`inject = ['slots']`（UI 席位）；若监听全局事件再追加 `'events'`。

**effect 清理点**（框架不管的资源，必须手写 disposer，红线5）：
1. `MediaRecorder`/`MediaStream`：stop 后逐条 `track.stop()`；
2. 录音 blob 的 `URL.createObjectURL`：unmount/完成时 revoke（对齐官方 revokePreview 范式 conversation:314-316）;
3. 若加 document 级键盘快捷键监听：removeEventListener（对齐 ui-attachment:570-581 范式）;
4. 进行中 fetch(ASR) 的 AbortController：abort()。

**事件/RPC 流向图**：

```
[🎤 click] (conversation.input.left 席位按钮)
   → getUserMedia({audio}) + MediaRecorder(mimeHint)        [浏览器]
   → stop → Blob(audio/<mime>)
   → POST {asrEndpoint}(multipart/binary)                   [dsh-im-plugin 网关路由]
       → ASR(asrModel) → { text }                           [服务端，密钥不出网关]
   ← 文本回传浏览器
   → 写入 composer 草稿（光标处插入）/ 或填充后再由用户编辑发送
   ❌ 不尝试构造 audio 内容块进 session.prompt —— wire 层仅 text/image（4.1 铁证）
```

> 草稿写入通道说明：`inputActions`（input.left 席位 standardProps 提供，runner 清单）面向提交/修剪；
> 直接改 draft 需经 conversation 输入机器 shell 面（`conversation/client.js:1501 SessionInputShell`，
> 经 `ctx.conversation.input.for(actx)` 解析，1480-1488）。骨架阶段先落"转写结果进剪贴板+toast"最简形态，
> 草稿直写作为增强项单独考证（超出本次任务书范围，已留 TODO）。

### 5.4 与既有 POST /api/upload 的关系

插件侧已有 `POST /api/upload`：语音链路应**复用它承载音频二进制**（或并列 `/api/transcribe`），避免第二套上传通道；图片链路则完全不需要它（base64 内联已是官方正道，4.2）。

---

## 【分段六】五问摘要（汇报用）

| # | 问题 | 结论（一句话） | 铁证锚点 |
| --- | --- | --- | --- |
| 1 | 附件按钮 | **不存在**。「＋」是命令菜单；附件仅有 粘贴/整页拖拽 两个隐形入口，无文件选择器；数据经 base64 内联进 `session.prompt`，无 HTTP 上传 | conversation:4075-4086、3823-3852；ui-attachment:563-573；connection:5398-5412 |
| 2 | 语音按钮 | **不存在且全链路为零**：MediaRecorder/getUserMedia/transcribe 全包零命中，图标集无麦克风，wire 层无 audio 块 | grep 三向零命中；index-ClqxG24t.js:93；connection:5398-5406 |
| 3 | 窄屏可见性 | **非隐藏，是根本没有**：构建 CSS 仅 prefers-reduced-motion 一种媒体查询；JS narrow(1024px) 只折叠侧栏；工具行窄屏照常渲染 | index-C6eRlFa6.css grep；layout:13/190-194 |
| 4 | 消息组装形态 | wire 仅 `{type:"text",text}` 与 `{type:"image",mediaType,data(b64),name?}`；payload={sessionId,mode:queue\|steer,content[],clientTimeZone?}；入库转 `{type:"image",attachment{...}}` | connection:5388-5431、9330-9346；conversation:284-313 |
| 5 | 路径评级 | **C 成立**：附件=C-lite（复用 `conversation.input.attachments` 席位的 `onAddImages` 补按钮即可）；语音=C-full（前端录音+网关 ASR 全新增，禁止构造 audio 块进 prompt wire） | runner:2524-2560 席位契约；骨架见 5.2/5.3 |

### 考证更正登记（对任务书的修正）

1. 主目标包 `dsh-client-ui-input` 不存在 → 实际主目标为 `dsh-client-ui-conversation`（InputBar 组件 :3560）。
2. demo 图「＋」语义更正：`t("input.commands")` 斜杠命令菜单，非附件入口。
3. runner 插槽清单描述"resident chrome (access mode, plan, attach)"中的 attach 与当前构建源码不符（3.3），以源码为准。

### 证据文件清单（全部只读）

| 文件 | 用途 |
| --- | --- |
| @deepseek-ai/dsh-client-ui-conversation/lib/client.js (10252 行) | InputBar 组件、草稿图片服务、提交链路 |
| @deepseek-ai/dsh-client-ui-attachment/lib/client.js (781 行，全文精读) | 拖拽/缩略栏/灯箱、插槽注册 |
| @deepseek-ai/dsh-client-connection/lib/client.js (10327 行) | prompt 线格式 schema、attachment RPC、插槽 fixture |
| @deepseek-ai/dsh-client-runtime/lib/client.js:7263 | readAttachment 会话方法 |
| @deepseek-ai/dsh-client-ui-layout/lib/client.js:13/165-195 | narrow 判定 |
| @deepseek-ai/dsh-cordis-client-runner/lib/client.js:2348-2800 | 内嵌插槽清单（席位契约权威） |
| @deepseek-ai/dsh-web-frontend/dist/assets/* | 图标导出表、产物 CSS 媒体查询 |

—— 考证完毕。Eta-2，2026-08-23 15:02:15 +0800 基准。
