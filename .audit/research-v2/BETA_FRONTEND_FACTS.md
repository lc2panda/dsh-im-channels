# GUI 前端机制事实清单（Beta 逆向考证）

- **出具时间**：2026-08-22 16:00:07 +08:00
- **考证人**：Beta 侦察队（香草少校 PM 麾下）
- **性质**：静态源码逆向，只读分析，零业务代码改动
- **分析对象**（按证据可信度排序）：
  1. `@deepseek-ai/dsh-client-ui-*` / `dsh-client-connection` / `dsh-client-modules` 各包 `lib/client.js`、`lib/index.js` —— **未压缩、带原始注释与行号的 ESM 源码**（tsdown 产物），是最高可信度证据层
  2. `@deepseek-ai/dsh-web-frontend@0.1.0-rc.8` dist 产物：`dist/assets/index-CA9Bpko5.js`（398,977 B）、`vendor-D22_Mp1f.js`（744,872 B）、`index-BNMwCG9c.css`（35,372 B）、`vendor-CjyC-hUb.css`；**无 .map 文件**（package.json `"files": ["dist", "!dist/**/*.map"]`）
  3. `@hono/node-server@2.1.1`（服务端 HTTP 层依赖）
- **产物结构**：`dist/` = index.html + manifest.webmanifest + favicon.svg + assets/{主 chunk、vendor chunk、两份 CSS、fonts/ KaTeX 字体、langs/ 23 个语法高亮懒加载 chunk}。**主 chunk 不含任何 UI 插件代码**——UI 全部经 `/plugins/<pkg>/client.js` 运行时加载（见 Q1 §1.4）。
- **部署唯一性核验**：工作区 `/Users/panda/Desktop/dsh/` 下不存在第二份前端 dist（find 无 `index-*.js`）；全局安装树只有 rc.8 这一套。

---

## 问一：响应式真相

### 结论
**官方内置了完整的窄屏响应式，且是"JS 断点主导 + CSS 媒体查询辅助"的双层结构。初步 grep 主 bundle 未发现 @media 的结论不成立——因为 UI 插件代码根本不在主 bundle 里，而在各 client.js 运行时模块中。** Demo 图形态在本版本源码层面可达；手机实测无折叠与 rc.8 源码矛盾，指向部署/缓存问题而非能力缺失（见 §1.6）。

### 1.1 核心断点：JS 层 `SIDEBAR_AUTO_COLLAPSE = 1024`
证据：`node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-client-ui-layout/lib/client.js`

```js
// :10-13
/** Viewport width below which the sidebar auto-collapses to the rail (deepsuite
* LG breakpoint); a manual toggle below it re-expands over the squeezed center
* (stores.ts narrowExpanded). */
const SIDEBAR_AUTO_COLLAPSE = 1024;
```

视口测量（AppFrame 组件）：
```js
// :165  初始值直接取 window.innerWidth
const [viewport, setViewport] = (0, react.useState)(() => window.innerWidth);
// :172-189  ResizeObserver 监听 frame 元素实际宽度（rAF 节流）
const observer = new ResizeObserver(() => {
    raf ??= requestAnimationFrame(() => { ... const width = el.getBoundingClientRect().width; if (width > 0) setViewport(width); });
});
observer.observe(el);
// :190-193  窄屏判定并广播到 store
const narrow = viewport < SIDEBAR_AUTO_COLLAPSE;
(0, react.useEffect)(() => { actions.setNarrow(narrow); }, [actions, narrow]);
// :194  折叠态合成：窄屏看 narrowExpanded 覆盖位，宽屏看宽度偏好是否为 0
const sidebarCollapsed = narrow ? !panels.narrowExpanded : panels.sidebar === 0;
```

三列让渡求解器（纯函数）：`:34-53 computeColumns(viewport, sidebar, details)`——窄屏折叠时侧栏保留 **56px rail**（`:35` `sidebar === 0 ? 56 : clampWidth(sidebar, 264, 420)`），中心列保底 640px，details 先归零。

store 动作（`:277-309 createLayoutStore`）：
```js
// :292-295  窄屏下切换按钮翻转的是 narrowExpanded 覆盖位而非宽度偏好
toggleSidebar: (d) => {
    if (d.narrow) d.narrowExpanded = !d.narrowExpanded;
    else d.sidebar = d.sidebar === 0 ? 280 : 0;
},
```

### 1.2 demo 左上角原生折叠按钮的驱动逻辑
证据：`dsh-client-ui-sidebar/lib/client.js`
- 按钮 JSX `:183-190`：`className: clsx(...iconButton, ...toggle)`，`aria-label: collapsed ? t("toggle.open") : t("toggle.collapse")`，onClick → `toggleSidebar()`
- 接线 `:283-284`：`toggleSidebar: () => { ctx.layout.toggleSidebar(); }` → ui-layout 的 `LayoutController.toggleSidebar()`（ui-layout client.js `:326-328`）→ store action（§1.1）
- 中英文案字典 `:248-257`：zh `"toggle.open": "打开侧边栏"` / `"toggle.collapse": "收起侧边栏"`
- CSS `:26`（内联字符串）：`.hHd-Xa_collapsed .hHd-Xa_toggle .hHd-Xa_panelIcon{display:none}` 等 rail 态图标切换规则——**按钮在折叠态常驻 rail 顶部**，即 demo 图左上角那枚。

### 1.3 CSS 层宽度断点普查（跨全部 38 个 client.js 内联 CSS + 两份 dist CSS）
用 Python 正则对全部产物做穷举统计（2026-08-22 15:55 +08:00 执行）：

| 查询条件 | 次数 | 所在包 | 作用 |
|---|---|---|---|
| `@media (width<=760px)` | 1 | dsh-client-ui-trajectory | 轨迹详情面板变右侧绝对定位浮层（`width:min(92%,420px)`+阴影） |
| `@media (width<=680px)` | 1 | dsh-client-ui-settings-plugin-inventory | 设置-插件清单页压缩 |
| `@media (width<=560px)` | 4 | dsh-client-ui-settings-models, workflow-run | 设置-模型页等窄排 |
| `@media (width<=720px)` | 2 | dsh-client-ui-user-questions | 用户提问卡窄排 |
| `@media (hover:hover)` | 2 | dsh-client-ui-conversation | 时间戳 tooltip 等悬停效果仅限鼠标设备 |
| `@media (pointer:coarse)` | 1 | dsh-client-ui-attachment | 触屏设备上附件移除按钮恒显 |
| `@container (... width<=620px)` | 1 | dsh-client-ui-trajectory | 轨迹表 kindTag 收缩为纯图标 |
| `@container (... width<=460px)` | 1 | dsh-client-ui-conversation | 会话区极窄压缩 |

原文示例（trajectory client.js `:2995` 内联 CSS 尾段）：
```css
@media (width<=760px){.Y0dWHa_details{z-index:5;border-left-color:var(--dsw-alias-border-l3);width:min(92%,420px);max-width:92%;position:absolute;top:0;bottom:0;right:0;box-shadow:-12px 0 32px #00000024}}
@container Y0dWHa_trajectory-table (width<=620px){.Y0dWHa_eventColumn{width:50px}...Y0dWHa_kindTagIcon{opacity:1;width:13px}...}
```
其余 @media 全部为 `prefers-reduced-motion` / `prefers-color-scheme`（无障碍/主题，非布局断点）。`matchMedia` 使用点：theme 包（系统深色检测）、agent-preset（reduced-motion）、attachment。**主 bundle 与 vendor 内 matchMedia=0、AbortController=0**（Q3 相关，见后）。

### 1.4 运行时加载链（为何主 bundle 里搜不到）
- `dist/index.html` 仅引 `index-CA9Bpko5.js` + vendor；但 `<meta name="viewport" content="width=device-width, initial-scale=1">` 存在（手机按设备宽度渲染）。
- 主 bundle 启动逻辑：`globalThis.__ModuleLoader__` 门面缺失即抛错 → `i.create({boot:n.__DSH_BOOT__, staticModules:Gd(),...})`。
- 注入方：`dsh-client-modules` node 半区在 index.html 上做 tap（其 lib/index.js `:238`）：注入 parser 预载 `<script src>` 与 `window.__DSH_BOOT__ = <json 引导图>`；`:289` 注册 `/plugins` 路由，`:155` 每个 client 模块 URL 为 `/plugins/${id}/client.js?rev=${rev}`。
- 磁盘实体：38 个 `lib/client.js`（33 个 ui 插件 + connection/hmr/locale/modules/runtime），如 `/opt/homebrew/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-client-ui-layout/lib/client.js`。
- ui-layout 的 package.json `"dsh": {"client": {"inject": [...], "platform": "web"}}` 确认入选 web boot 图。

### 1.5 demo 图其余元素的源码对应物
- 「对话/轨迹」Tab：`dsh-client-ui-conversation/lib/client.js:6029` `"view.chat": "对话"`；`dsh-client-ui-trajectory/lib/client.js:50` `"view.trajectory": "轨迹"`
- 工具调用轨迹折叠行：trajectory 表格 `data-collapsed-summary` 行 + `.Y0dWHa_collapsedTurnContent`（client.js `:2995` CSS 与 `:4290 TrajectoryTable` props `collapsedTurns/onToggleTurn`）
- 底部轮次统计条：`dsh-client-ui-conversation/lib/client.js:2938-2956`：`stats.counts`（轮×步）、`stats.llm`、`stats.toolCall`、`stats.ttftAverage`（首 token 平均）、`stats.tokensPerSecond`、`stats.cacheHit` ——与 demo「7 轮 · 57 步｜LLM 24m1s · 工具调用 3m10s｜首 token 平均 6.2」逐项对应。

### 1.6 「手机实测无原生折叠」的判定
rc.8 源码在 <1024px 时必然进入 rail 态且 rail 上有折叠按钮（§1.1/§1.2）。实测矛盾的解释候选（按可能性排序）：
1. 手机浏览器缓存了旧版 `index-*.js` 或旧版某 client.js（`?rev=` 参数可防 client 模块陈旧，但 index.html 本身可能被缓存）；
2. 实测时部署的是升级前的旧安装；
3. 观察误读：rail 态本就只剩 56px 细条 + 左上按钮，若期望"完全隐藏"则观感不符。
**处置建议**：手机强刷后核对 Network 面板中主资源 hash 是否为 `index-CA9Bpko5.js`、`/plugins/@deepseek-ai/dsh-client-ui-layout/client.js` 是否 200。

### 1.7 外部适配可用 DOM/CSS 挂点（若需增强至 demo 形态）
| 挂点 | 位置 | 说明 |
|---|---|---|
| `div.pI_x6G_frame` | AppFrame 根 | inline style `grid-template-columns: ${cols}px minmax(0,1fr) ${cols}px`，外部覆盖需 `!important` 或改 style 属性 |
| `[data-sidebar-collapsed]` / `[data-details-collapsed]` / `[data-dragging]` | frame 属性钩子 | 状态选择器入口 |
| `div.pI_x6G_sidebarCol / _centerCol / _detailsCol / _overlayLayer` | 三列 + 浮层 | 列容器 |
| `[data-shell-overlay]` | overlayLayer | shell 级弹层挂点 |
| `button.hHd-Xa_iconButton.hHd-Xa_toggle` | 侧栏品牌行 | 折叠开关本体（aria-label 可用于稳定选择） |
| `.hHd-Xa_root / .hHd-Xa_collapsed` | 侧栏根 | rail/wide 双态类 |
| `<style data-plugin-css="@deepseek-ai/dsh-client-ui-layout/AppFrame.module.css">` | document.head | 各插件内联样式注入机制，外部样式表可后置覆盖 |

---

## 问二："settings unavailable in this browser" 判定条件

### 结论
**触发条件：页面 hostname 非环回（手机经 LAN IP 访问时必现）。根因不是 API 缺失，而是 `settings.*` RPC 属于 PRIVILEGED_METHODS，被强制锁定 loopback-only；前端镜像层因此对远程浏览器直接置为不可用态。**

### 触发链（自底向上）
1. 服务端门禁：`dsh-client-connection/lib/index.js:504-520`
```js
const PRIVILEGED_METHODS = new Set([
  "agentPreset.read","agentPreset.copy","agentPreset.openDocument","agentPreset.remove",
  "host.pickDirectory","host.openPath",
  "settings.describe","settings.openDocument","settings.update","settings.replace","settings.mutate",
  "credentials.describe","credentials.set","credentials.unset",
  "llm.discoverModels"]);
```
   `apply()` `:538`：`if (method !== void 0 && PRIVILEGED_METHODS.has(method) && !isTrustedApiRequest(request, [])) return new Response("forbidden", { status: 403 });` ——注意传**空 trust list**，即 trustedHosts 配置也解不了锁，唯有 loopback。
2. 前端镜像降级：`dsh-client-ui-settings/lib/client.js:1339`（apply 内）
   `const mirror = new SettingsDescribeMirror(connection.api, connection.isLoopback ? "host" : "memory");`
   构造器 `:1197-1203`：`persistence === "memory"` 时初始 snapshot `{status:"unavailable", view:void 0}`，且 `load()`/`ensure()` 直接空转（`:1229-1231, :1243-1247`）——远程页面根本不会发出 settings.describe 请求。
3. isLoopback 来源：`dsh-client-connection/lib/client.js:10279`
   `isLoopback: pageLocation === void 0 || isLoopbackHostname(pageLocation.hostname)`
   判定式 `:10247-10252`：hostname === `"localhost"` 或 `"[::1]"`，或四段 IPv4 且首段为 `127`（127.0.0.0/8）。
4. 抛错点：`dsh-client-ui-settings-models/lib/client.js:548-551`
```js
const [providersResponse] = await Promise.all([this.api.llm.providers({}), this.describeFace.ensure()]);
if (!providersResponse.result.ok) throw new Error(providersResponse.result.error.message);
const mirrored = this.describeFace.getSnapshot();
if (mirrored.view === void 0) throw new Error(mirrored.error ?? "settings are unavailable in this browser");
```
   随后 `:557-560` 写入 store `{status:"error", error:message}`，模型设置页展示该文案。（该字符串全安装树仅此一处。）

### 解除条件
- 让页面 origin 的 hostname 落在环回集合：localhost / [::1] / 127.x.x.x。实操：在本机浏览器使用；或 SSH 隧道/端口转发把手机流量落到本机环回再以 localhost 形式访问（需应用层转发保持 Host 头一致，见 Q4）。
- 配置 `trustedHosts` **不能**解除本限制（privileged 二道门固定空表）。
- 设计依据注释（index.js `:491-494`）："`trustedHosts` is a DNS-rebinding fence, explicitly not authentication, so the whole configuration plane stays loopback-same-origin until a real authentication layer exists."

---

## 问三：历史加载 abort（"The user aborted a request"）

### 结论
**该报错文本不在前端任何产物中（全树 grep 仅命中 `@hono/node-server@2.1.1`），它是服务端控制台日志：客户端连接在响应中途断开时打印。最典型诱因是前端 RPC 层自带的 30 秒 unary 超时主动掐断请求（大历史加载超 30s 即复现），其次是锁屏/切网/刷新导致的物理断连。"internal" 是 host 端通用错误码桶。**

### 产生链路
1. 文本源头：`node_modules/@hono/node-server/dist/index.mjs:865-867`
```js
const handleResponseError = (e, outgoing) => {
    const err = e instanceof Error ? e : new Error("unknown error", { cause: e });
    if (err.code === "ERR_STREAM_PREMATURE_CLOSE") console.info("The user aborted a request.");
```
2. 断连捕获：同文件 `:845-852 makeCloseHandler`——outgoing close 且未写完时 `req[abortRequest]("Client connection prematurely closed.")`；`:482-485` 该调用 abort 掉 Request 级 AbortController，handler 侧流写入随之抛 ERR_STREAM_PREMATURE_CLOSE。
3. 客户端谁发的信号：`dsh-client-connection/lib/client.js:6124`
```js
const DEFAULT_TIMEOUT_MS = 3e4;
/** Default timeout for bounded unary calls (rpc-compare 2026-07-19: a hung host must not leave callers pending forever). */
```
   `:6187-6188 postJson`：
```js
const requestSignal = timeoutPolicy === "default"
    ? signal === void 0 ? AbortSignal.timeout(this.timeoutMs)
                        : AbortSignal.any([AbortSignal.timeout(this.timeoutMs), signal])
    : signal;
```
   即**每个默认策略的 unary POST（含历史查询）都被浏览器端 30s 定时器看护**；超时→fetch abort→TCP 断→服务端打印上述日志。事件双下行（mux/host）走 WebSocket，由 `:77-130` 连接循环管理（断线自动重连退避），不受 30s 限制。
4. 前端无全局 fetch 超时以外的取消器：主 bundle/vendor 中 AbortController 出现 0 次；AbortController 仅存在于 client 模块（connection/conversation InputMachine 提交机 `:444,:794`、input-trigger 等），提交机 abort 只作用于发送尝试，与历史加载无关。

### "internal" 标记含义
host→browser 错误码桶中的"未分类 host 侧失败"，非业务拒绝：
- `dsh-client-connection/lib/client.js:545-553 transportError()`：传输层异常统一包装为 `{ok:false, error:{code:"internal", message, details:{}}}`
- `dsh-client-connection/lib/index.js:356-368 failureFrame()`：WebSocket 下行泵异常时下发 `stream/error` 帧，`code:"internal"`
- 对照面：信封校验失败走 `code:"bad-request"`（index.js `:289-293, :305`）。轨迹/会话里看到 internal 即"host 处理途中炸了，原因看服务端日志"。

---

## 问四：browser-trust fence 完整规则

### 结论
**受信任判定 = 四条顺序检查（Host 合法性 → 环回/trustedHosts → Fetch-Metadata → Origin 同源）。除此之外不校验 Cookie、自定义头、token，也不存在首次配对流程——设计注释明确声明它不是认证层。**

### 判定函数全文
`dsh-client-connection/lib/index.js:184-198 isTrustedApiRequest(request, trustedHosts)`：
```js
const host = header(request.headers, "host");
if (host === void 0) return false;                      // ① 必须有 Host 且可解析
const hostUrl = parseAuthority(host);
if (hostUrl === void 0) return false;
if (!isLoopbackHostname(hostUrl.hostname) && !isTrustedAuthority(hostUrl, trustedHosts)) return false;
                                                        // ② hostname ∈ loopback ∪ trustedHosts
if (header(request.headers, "sec-fetch-site") === "cross-site") return false;
                                                        // ③ Fetch-Metadata：cross-site 一票否决
const origin = header(request.headers, "origin");
if (origin === void 0) return true;                     // ④ Origin 缺失放行（非浏览器/curl）
try { return new URL(origin).host === hostUrl.host; }   //    有 Origin 则必须与 Host 同源
catch { return false; }
```
- 环回判定 `:100-104`：`localhost`、`[::1]`、`127.0.0.0/8`（逐段数字 ≤255 校验）。
- trustedHosts 匹配 `:160-177 canonicalAuthority/isTrustedAuthority`：条目带端口=精确匹配 `host:port`；不带端口=该 host 任意端口；双侧经 WHATWG 规范化比较（大小写、冗余 `:80` 不影响）。条目合法性 `:148-152 assertTrustedAuthority`：必须是裸 authority，`0x7f.0.0.1`、带路径、带 userinfo、悬挂冒号等一律启动即抛错。
- 配置入口 `:480-483`：`Config = z.object({ trustedHosts: z.array(String).default([]), maxRequestBodyBytes: ... })`。

### 执行点（全部 403 "forbidden"）
| 执行点 | 位置 | 信任参数 |
|---|---|---|
| `/api/*` 前缀路由 | index.js `:553-558` | 全量 trustedHosts |
| privileged 方法二道门 | index.js `:538` | **空表（锁 loopback）** |
| 共享通道 interceptor（authority==="loopback"） | index.js `:237` | 空表 |
| WebSocket 升级（mux/host 下行） | index.js `:567-576` + `:456-465 rejectWebSocketUpgrade`（裸写 `HTTP/1.1 403 Forbidden`） | 全量 trustedHosts |

### 明确不做的事（设计边界，注释原文）
- `:107-120`：防御对象是 DNS rebinding 与跨站请求；"over plain HTTP a browser attaches neither Origin nor Fetch-Metadata to reads … so an unmarked request may still be a rebound browser read and Host is the one header rebinding cannot forge"；"Network reachability and authentication stay out of scope … this fence is not an auth layer."
- `:500-502`：模型目录（`llm.providers`/`llm.models`）刻意**不在**特权清单，LAN 客户端的模型选择器合法需要它。
- 无 Cookie 校验、无 CSRF token、无配对握手（全文件与 webserver 包 grep 无 pairing/cookie 逻辑）。

### 对移动端部署的直接推论
手机经 LAN IP 访问：普通会话/RPC 可用（Host=LAN IP 若在 trustedHosts，或绑定即 LAN IP 字面量由 CLI 自动派生条目 `:166-168` 注释）；但 Q2 特权面（设置/凭据/目录对话框/discoverModels）一律 403 → 前端表现为"settings are unavailable in this browser"。这是**设计使然**，非 bug。

---

## 证据可复现命令备忘
```bash
ROOT=/opt/homebrew/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai
grep -n "SIDEBAR_AUTO_COLLAPSE\|narrowExpanded" $ROOT/dsh-client-ui-layout/lib/client.js
grep -rn "unavailable in this browser" $ROOT --include="*.js"
grep -n "user aborted a request" $ROOT/../@hono/node-server/dist/index.mjs
sed -n '184,198p' $ROOT/dsh-client-connection/lib/index.js
# 断点普查（Python 正则，脚本见考证过程记录）
```

## 铁律遵守声明
- 本次考证仅执行读取类命令 + 写入本报告文件 + git add 本文件；未修改任何 src/dist/配置。
- 所有结论均锚定具体文件与行号，关键段落附原文引用；无凭印象表述。
