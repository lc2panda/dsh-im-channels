# 《移动端实测问题清单》— Alpha 侦察报告

- **执行者**：Alpha（侦察队批次 1，a6d2acab）
- **上级**：🌿 香草少校（PM）
- **性质**：侦察论证，未修改任何 src/ 业务代码；临时探针全部走 WebBridge 页面内 evaluate，无落盘脚本残留
- **任务书时间**：2026-08-22 15:40 +08:00 起
- **报告落盘时间**：2026-08-22 16:26 +08:00
- **时间真实性校验**：本机 `date` = 2026-08-22 16:18:21 +0800（UTC 08:18:21）；外部源 timeapi.io = 2026-08-22T16:18:20.973 Asia/Shanghai；**偏差 1 秒 ≤ 100 秒 ✅**（worldtimeapi.org 本轮超时未响应，以 timeapi.io 单外部源 + 本机自洽判定）

---

## 一、环境基线（实测）

| 项 | 值 | 证据 |
|---|---|---|
| 生产 GUI | `node /opt/homebrew/bin/dsh web` PID 99892，14:25:16 启动，:3080 HTTP 200 | `ps -p 99892`、`curl :3080` |
| 门禁网关 | :3082 监听（侦察初期 PID 1854 → 16:04 后被 PM 团队重启为 PID 5006），无凭证 HTTP 401 | `lsof -i :3082`、curl |
| 公网隧道 | cloudflared PID 280 `--url http://127.0.0.1:3082 --protocol http2`（14:31 启动）；metrics 端口 127.0.0.1:20241 存活 | `ps aux`、`curl :20241/metrics` |
| 公网入口 | https://portal-franklin-sub-when.trycloudflare.com（PM_BATTLE_LOG.md 14:35 战报与隧道启动时间吻合） | 文档 + 进程时间互证 |
| 隧道质量 | metrics：`request_errors 250`；响应码分布 200×738 / **403×113** / 500×2 / 401×3 | `curl http://127.0.0.1:20241/metrics` |
| 浏览器控制 | CDP :18765 ❌ 不可用；Kimi WebBridge :10086 ✅（extension_connected:true）完成全部实测 | 见 §二 |

---

## 二、CDP 对接结论：通道死亡，改用 WebBridge 替代路径

### 2.1 CDP :18765 复测（不通）

```
$ lsof -i :18765 -P -n          → （空输出）EXIT=1
$ curl http://127.0.0.1:18765/json/version
  curl: (7) Failed to connect to 127.0.0.1 port 18765 ... EXIT=7
$ ps -axo pid,args | grep -i 'Google Chrome' | grep -v Helper
  → 全部 Chrome 进程均无 --remote-debugging-port 参数
```

**结论**：
1. ws://127.0.0.1:18765 无任何监听者；Chrome 未带 remote-debugging 启动参数；
2. 该端口并非 Chrome DevTools 协议标准端口，"CDP Bridge 插件通道"说法在本机无对应实体——即使浏览器开着也不会监听（除非安装了会自建本地服务的桥接扩展并激活，当前扩展清单中无此类项）；
3. **替代路径**：本会话可用技能 kimi-webbridge（守护进程 :10086 + 浏览器扩展 fldmhceldgbpfpkbgopacenieobmligc v1.11.6，状态 `running:true, extension_connected:true`）。它提供 navigate/evaluate/screenshot/network 抓包能力，本次侦察的全部浏览器实测由它完成。
4. **局限声明**：WebBridge 不具备 CDP 的 `Emulation.setDeviceMetricsOverride` 设备仿真能力，故 iPhone 14 视口仿真未执行；功能性问题①②的复现不依赖视口（见 §四/§五 归因链均为 hostname 判定与传输层问题）；UI 问题③以官方断点源码考证（Beta）+ DOM 结构取证替代。

### 2.2 实测方法学

- 会话名 `alpha`；先导航公网入口写入门禁 Cookie（模拟门禁页行为：`document.cookie='dsh_gate=…;path=/;max-age=604800;SameSite=Lax'`）再重载捕获完整启动流量；
- network 工具抓取请求清单；evaluate 执行只读 RPC 探针与 WS 握手探针；screenshot 落盘三张证据图。

---

## 三、问题① 「settings are unavailable in this browser」— 已完整复现 + 源码级归因

### 3.1 复现证据

- **公网页面**（hostname=`portal-franklin-sub-when.trycloudflare.com`）：设置 → 模型页显示
  **「加载提供方目录失败: settings are unavailable in this browser」+ 重试按钮**
  截图：`.audit/research-v2/assets-alpha/alpha-shot-01-settings-public.png`（副本 `/tmp/alpha-shot-01-settings-public.png`）
- **对照页面**（同一网关同一 Token，hostname=`127.0.0.1:3082`）：模型页正常渲染 DeepSeek/openrouter/Claude/Grok/DS 五个提供方
  截图：`assets-alpha/alpha-shot-03-loopback-settings-ok.png`
- **网络层对照**（performance 资源时间线）：

| 页面 | `/api/llm.providers` | `/api/settings.describe` | 结果 |
|---|---|---|---|
| 公网（非 loopback） | 1 次，HTTP 200 | **0 次（从未发出）** | ❌ 报错 |
| loopback 过网关 | 1 次，HTTP 200 | **1 次** | ✅ 正常 |

### 3.2 根因链（源码行号）

1. UI 判定：`@deepseek-ai/dsh-client-ui-settings-models/lib/client.js:551`
   ```js
   if (mirrored.view === void 0) throw new Error(mirrored.error ?? "settings are unavailable in this browser");
   ```
2. 镜像跳过加载：`dsh-client-ui-settings/lib/client.js:1246-1248`
   ```js
   ensure() { if (this.persistence === "memory") return Promise.resolve(); ... }
   ```
3. **persistence 由连接回环性决定**（同文件 `:1166` 与 `:1340`）：
   ```js
   connection.isLoopback ? "host" : "memory"
   ```
4. isLoopback 只认回环主机名：`dsh-client-connection/lib/client.js:10247-10250`（localhost / [::1] / 127.0.0.0/8），`:10279` 由 `location.hostname` 计算。

### 3.3 定性

- **官方 GUI 设计行为**（远程浏览器禁用设置面，设计注释明确 settings RPC loopback-only；Beta 问二同口径：trustedHosts 也解不了锁）：手机经公网域名访问时 `isLoopback=false` 必然成立 → 设置面必然不可用。**非网关缺陷、非 fence 拦截、非网络故障**（llm.providers 在公网照样 200）。
- 修复方向提示（供 PM 决策）：该限制的解除不在前端配置层；若公网需要设置面，需官方认证层或反代侧将页面源伪装为 loopback 主机名（如 hosts/域名技巧），属架构级决策。

---

## 四、问题② 「历史加载失败：The user aborted a request.（internal）」— 断点定位到网关 WS 代理缺 Origin 改写

### 4.1 决定性实验（分层隔离）

手工 HTTP 升级请求（curl）：

| 目标 | Origin 头 | 结果 |
|---|---|---|
| 直连 GUI `ws://127.0.0.1:3080/api/events.mux` | `http://127.0.0.1:3080`（同源） | **101 Switching Protocols**（流开始传输，curl 因流不结束超时=正常） |
| 经网关 `http://127.0.0.1:3082/api/events.mux` | `http://127.0.0.1:3082`（网关源） | **HTTP 403** |
| 经网关（新进程 PID 5006 复测） | 同上 | **HTTP 403**（缺陷在最新代码仍在） |
| 经网关 | **不带 Origin** | **HTTP 101 成功** |

真实浏览器 WS 探针（页面内 `new WebSocket()`，浏览器按规范必发页面源 Origin）：

```
公网页面   wss://portal-….trycloudflare.com/api/events.mux|host → ERROR, ERROR
loopback 页 ws://127.0.0.1:3082/api/events.mux|host            → ERROR, ERROR
```

### 4.2 缺陷位置（源码行号，含最新 commit 23663bd 版本复核）

`src/channels/web.ts:779-787` `proxyWsUpgrade`：
```ts
const up = httpRequest({
  host: target.hostname, port: target.port || 80,
  path: req.url, method: req.method,
  headers: { ...req.headers, host: target.host },   // ← 只改写了 host
})
```
对比 HTTP 分支 `proxyToGui`（`:692-695`）有 trust fence 对策：
```ts
// trust fence 对策：外域 Origin/Referer 会 403，统一改写为 GUI 自身源
if (headers.origin) headers.origin = localOrigin
if (headers.referer) headers.referer = localOrigin + '/'
```
→ **WS 分支漏掉同样的 Origin/Referer 改写**。GUI 的 browser-trust fence 规则（Beta 问四全文引证：有 Origin 则必须与 Host 头同源，Origin 缺失放行）解释了上表全部结果：网关把 Host 改成 GUI 源但透传了页面源 Origin → 不同源 → 403；无 Origin（curl）→ 放行 101。

### 4.3 连锁反应（为什么表现为「历史加载失败」与「暂无会话」）

1. 浏览器实时流载体是 WebSocket：`dsh-client-connection/lib/client.js:10112-10133`（`/api/events.mux`、`/api/events.host`，`readWebSocket`）。经网关必 403 → 连接层永远无法就绪。
2. 实测连接重试风暴：host.describe 在公网页被抓到 **9 次**、loopback 网关页 **7 次**（正常直连仅个位数初始化调用）。
3. 连接就绪才拉列表：`dsh-client-runtime/lib/client.js:10520 onConnected → 8447-8448 handleConnected(){ refreshList() …}` —— 永不触发 → 两个测试页面侧栏均「暂无会话」（截图 02 可见）。
4. abort 链路（UI 文案来源）：
   - UI 渲染模板：`dsh-client-ui-conversation/lib/client.js:6108` `"chat.loadError": "历史加载失败：{message}（{code}）"`，`:5739` 注入 `openError.message/code`；
   - 错误折叠：`dsh-client-runtime/lib/client.js:344-351 transportError()` 将 catch 到的异常统一折叠为 `{code:"internal", message:e.message}` —— **「（internal）」即此**；
   - 异常甄别实验（本机 Chrome 140 实测）：`controller.abort()` 中止 fetch → `AbortError`（本机措辞 "signal is aborted without reason"；Blink 经典构建/Android WebView 措辞正是 **"The user aborted a request."**，指挥官手机消息与其吻合）；`AbortSignal.timeout()` 按 WHATWG 规范产生的是 `TimeoutError`。→ 指挥官所见是 **abort() 族中止**而非 30 秒熔断、也非 TypeError 网络错误；
   - 中止发起者：连接代际更替时的在途请求取消——`client-connection/lib/client.js:58 this.current?.abort()`、`:91` generation 变更 `ac.abort()`；`dsh-api-gateway/lib/client.js:150/158` namespace install 失败/dispose 时 `token.abort.abort()`。WS 403 重试风暴使代际高频更替，正在飞行的 `session.history` unary 被连带取消 → 手机端渲染「历史加载失败：The user aborted a request.（internal）」。
5. unary 通路本身畅通的反证：页面内探针 `POST /api/session.history` → **HTTP 200 / 7ms**（返回 bad-request 仅因探针 payload 缺字段，恰好证明链路通）——问题不在 HTTP RPC 层，在流通道缺失引发的连接生命周期动荡。
6. 与 Beta 问三的关系：Beta 判定该字符串源于服务端 hono 日志（`@hono/node-server` ERR_STREAM_PREMATURE_CLOSE 时 console.info 字面量）并归因 30s 超时。**本队实测修正**：(a) 服务端日志字符串不会自行进入前端 UI；(b) 30s 超时产生 TimeoutError 而非 AbortError，与指挥官所见消息族不符；(c) 手机 Blink 内核的经典 fetch-abort 消息恰为 "The user aborted a request."，且中止发起者是连接代际更替的 abort()——与本队 WS 403 重试风暴根因自洽。两报告互补：Beta 给出服务端日志出处，Alpha 给出 UI 渲染路径与中止发起者。

### 4.4 定性与修复方向（供 PM 决策，未动码）

- **修复点唯一且最小**：`proxyWsUpgrade` 补齐与 `proxyToGui` 相同的 Origin/Referer 改写（约 2 行）。修后经网关的 mux/host 流可建立，连接就绪 → 会话列表/历史恢复，「历史加载失败」与「暂无会话」应同步消失。
- 附注：`manifest.webmanifest` 在公网 401（抓包实证 ×2），属低危体验项，可在门禁放行清单中加入或前端 fetch 补凭证。

---

## 五、问题③ 移动端 UI 形态 — 以 Beta 源码考证为准 + DOM 结构取证

1. **官方自带完整窄屏响应式**：JS 断点 `SIDEBAR_AUTO_COLLAPSE = 1024` + 38 个 client.js 内联 CSS @media 辅助（Beta §1.1–1.3 引证，commit 23663bd 已据此撤除注入层 v1）。本队 DOM 取证与之一致：
   ```
   body > div#root > div[data-slot=root]
     > div.pI_x6G_frame[grid-template-columns:280px minmax(0px,1fr) 0px][data-details-collapsed=true]
       > div.pI_x6G_sidebarCol > div[data-slot=sidebar] > .hHd-Xa_root[width:280px]（logoRow/brand…）
   body > browser-mcp-container（扩展注入物，非 DSH 产物）
   ```
   桌面 1920px 下存在原生「收起侧边栏」按钮（snapshot 实证）；窄屏折叠由官方 JS 断点接管——**无需自研汉堡抽屉**。
2. **手机端「无响应式」的首因指向陈旧 index.html 缓存**（Beta §1.6；新版网关已对 text/html 加 `cache-control: no-store, must-revalidate`，web.ts:756 实证）——待网关重启后手机强刷验证。
3. **注入层撤除后的现状核对**：运行中的旧网关进程仍回传 `/api/mobile-probe`（204，抓包实证），属撤除前的遗留行为；PM 重启后（现 PID 5006 为新版 dist）该探针不再注入。dist 中保留 mobile-probe 路由处理但不再向 HTML 注入（grep 复核 dist/channels/web.js 含 3 处匹配，均为路由残留，无害）。
4. iPhone 14 视口仿真未执行（CDP 死亡、WebBridge 无设备仿真能力，局限已在 §2.1 声明）；功能归因不依赖视口，UI 终验建议在网关 WS 修复后用真机过公网复核。

---

## 六、证据清单（命令 + 输出 + 截图路径）

| # | 证据 | 路径/命令 |
|---|---|---|
| E1 | CDP 端口死亡 | `lsof -i :18765` 空 / `curl :18765/json/version` exit 7 |
| E2 | 公网设置页报错截图 | `.audit/research-v2/assets-alpha/alpha-shot-01-settings-public.png` |
| E3 | loopback 网关降级态截图（暂无会话） | `assets-alpha/alpha-shot-02-loopback-gateway.png` |
| E4 | loopback 设置页正常截图（五提供方） | `assets-alpha/alpha-shot-03-loopback-settings-ok.png` |
| E5 | settings.describe 发出/未发出 对照 | performance 资源时间线 evaluate 输出（§3.1 表） |
| E6 | WS 升级 403/101 三态对照 | curl 手工升级命令组（§4.1 表） |
| E7 | 浏览器内 WS 探针 ERROR×4 | evaluate `(async()=>new WebSocket(…))` 输出（§4.1） |
| E8 | unary session.history 200/7ms | evaluate fetch 探针输出（§4.3-5） |
| E9 | host.describe 重试风暴 9/7 次 | network list 计数（§4.3-2） |
| E10 | 隧道 403×113 / errors 250 | `curl :20241/metrics` |
| E11 | 时间双源校验 | timeapi.io vs `date`，偏差 1s |

## 七、遗留事项（移交 PM）

1. `proxyWsUpgrade` Origin/Referer 改写补丁（最小修复，2 行级）→ 修复后真机回归三问题中的①②表现。
2. 设置面的 loopback-only 是官方设计，公网是否解锁需指挥官裁决（涉及官方认证层/域名策略，非补丁可解）。
3. 手机端强刷验证 no-store 生效后官方响应式形态（问题③终验）。
4. WebBridge 会话标签已随本报告提交清理（close_session）。

— Alpha，2026-08-22 16:26 +08:00
