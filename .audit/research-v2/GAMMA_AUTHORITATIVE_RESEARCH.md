# 《方案参考清单》— Gamma-2 权威调研报告

> **任务书**：Gamma-2 调研任务（接替中断的 Gamma）｜**上级**：🌿 香草少校（PM）
> **执行者**：Gamma-2（联网调研子 agent，不写业务代码）
> **任务起算**：2026-08-22 16:20 +08:00（任务书口径）｜**实际开工**：2026-08-22 16:08:05 +08:00
> **落盘路径**：`dsh-im-plugin/.audit/research-v2/GAMMA_AUTHORITATIVE_RESEARCH.md`
> **铁律遵守声明**：全部来源经 web_search 检索 + curl 实测可达性验证 + GitHub API 实测数据，未编造；单源观点一律标注"待证"（见附录B）。

---

## 0. 时间真实性校验记录（先于一切）

| 项目 | 值 |
|---|---|
| 校验时刻 | 2026-08-22 16:08:05 ~ 16:08:21 +08:00 |
| 本机系统时间 | 2026-08-22 16:08:05 +08:00 |
| 网络源A timeapi.io (Asia/Shanghai) | 2026-08-22T16:08:21 +08:00 |
| 网络源B worldclockapi.com (UTC→+08:00) | 2026-08-22T08:08Z = 2026-08-22 16:08 +08:00 |
| 网络源 worldtimeapi.org | 不可达（弃用） |
| **最大偏差** | **≈16 秒 ≤ 100 秒 → 判定：通过** ✅ |
| 与任务书起算时间关系 | 本报告全部检索时刻早于/接近 16:20 起算点，时间轴自洽 |

本报告所有时间均为绝对时间 `YYYY-MM-DD HH:mm:ss +08:00`，无相对时间描述。

---

## 课题1：反向代理场景下减少前端 RPC 超时的工程手段

### 1.1 核心结论

**问题本质**：DSH GUI 每个 unary RPC 自带 `AbortSignal.timeout(30s)`（前端硬编码，代理层**无法延长**）。因此代理层的唯一可行路径是**缩短响应到达时间**：降低 TTFB + 缩小传输体积 + 消除重复握手。四项手段按投入产出比排序：

1. **keepAlive 连接池（首选，零风险）**：`http.Agent({keepAlive:true})` 复用上游 TCP/TLS 连接，省去每次 RPC 的握手往返（弱网高 RTT 下每次省 1~3 个 RTT，即数百 ms~秒级）。Node 官方文档明确提供 `keepAlive / keepAliveMsecs / maxSockets / maxFreeSockets / scheduling` 配置项。
2. **压缩协商透传（首选，零 CPU）**：网关**不修改 body 时**，原样透传客户端 `Accept-Encoding` 与上游 `Content-Encoding` 压缩响应体（node-http-proxy 类流式转发天然如此，零解压成本）。若上游未压缩，网关可对 JSON 响应补压。web.dev 官方 codelab 实测文本载荷 225KB → 61.6KB（约 -73%），Brotli 相比 gzip 还能进一步减小体积。
3. **流式提前 flush（关键，直击 30s 自掐）**：收到上游响应头后立即 `res.writeHead(...)` + `res.flushHeaders()`（Express/Node 原生支持），再 `pipe` 上游 body。首字节先行到达，客户端 30s 计时器内先见到 TTFB；配合 nginx 侧 `proxy_buffering off`（或响应头 `X-Accel-Buffering: no`）防止中间层攒包。
4. **上游 HTTP/2 或 undici 池化（中期优化）**：Node 官方 `http2` 模块（`http2.connect()` 会话多路复用）；或改用 undici（Node 官方 HTTP/1.1 客户端，连接池 + pipelining），其 `H2CClient` 还支持明文 h2c 上游。多请求复用同一连接，消除队头排队。

**弱网移动端大 payload RPC 业界通用对策**（web.dev / MDN 口径）：文本压缩（gzip/brotli）、分页/游标增量、条件请求（`ETag`/`If-None-Match` 304 短响应）、图片与资源按需加载。对 DSH 场景：大列表 RPC 应走分页而非全量；流式/SSE 接口本身不受 unary 30s 约束（DSH 聊天流式已天然豁免）。

### 1.2 对 DSH 网关的配置级落地建议（可直接抄）

```js
// ① keepAlive 连接池（Node http 模块官方选项）
const http = require('node:http');
const upstreamAgent = new http.Agent({
  keepAlive: true,        // 复用连接
  keepAliveMsecs: 30_000, // 空闲保活
  maxSockets: 128,        // 并发上限
  maxFreeSockets: 32,     // 空闲池上限
  scheduling: 'lifo',     // 优先复用最热连接
  noDelay: true,          // 禁 Nagle（v18+ 默认 true）
});
// 转发时挂载：https.request(upstream, { agent: upstreamAgent, ... })
```

```js
// ② 压缩透传 + ③ 流式提前 flush（转发核心骨架）
server.on('request', (clientReq, clientRes) => {
  // 透传压缩协商：不要删 Accept-Encoding，不要解压 body
  const up = http.request(upstreamOptions, (upRes) => {
    clientRes.writeHead(upRes.statusCode, upRes.headers);
    clientRes.flushHeaders();          // ← 首字节先行，30s 计时器内先到 TTFB
    upRes.pipe(clientRes);             // ← 纯流式透传，零攒包零解压
  });
  clientReq.pipe(up);
});
// 若网关部署在 nginx 之后：上游 location 加 proxy_buffering off;
// 或由网关响应头自带 X-Accel-Buffering: no
```

```
# ④ nginx 侧（若存在）：关闭缓冲 + 长连接复用
upstream dsh { server 127.0.0.1:<port>; keepalive 32; }
proxy_http_version 1.1;
proxy_set_header Connection "";
proxy_buffering off;
```

**优先级建议**：①+②+③ 为一个下午可完成的配置级改造，预期消除大部分"慢网 30s 自掐"；④ 视部署拓扑选做；undici/h2c 重构为中期项，暂不动。

### 1.3 来源清单

| # | 来源 | 链接 | 检索/验证时刻 (+08:00) | 可信度 |
|---|---|---|---|---|
| 1 | Node.js 官方文档 http.Agent（keepAlive/maxSockets/scheduling 选项原文已取证） | https://nodejs.org/api/http.html#new-agentoptions | 2026-08-22 16:08:57 检索；16:17 原文取证；16:16 curl=200 | A（官方一手） |
| 2 | Node.js 官方文档 http2 模块 | https://nodejs.org/api/http2.html | 2026-08-22 16:14 curl=200 | A |
| 3 | undici 官方文档（Node 官方 HTTP 客户端，连接池/pipelining） | https://undici.nodejs.org/ | 2026-08-22 16:14 curl=200 | A |
| 4 | undici H2CClient（明文 h2c 上游客户端） | https://undici.nodejs.org/api/H2CClient | 2026-08-22 16:10:38 批次检索；16:14 curl=200 | A |
| 5 | MDN Accept-Encoding（压缩协商标准语义） | https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Accept-Encoding | 2026-08-22 16:09:43 批次检索 | A |
| 6 | MDN HTTP Compression（压缩总览） | https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Compression | 2026-08-22 16:17 curl=200 | A |
| 7 | nginx 官方 ngx_http_proxy_module（proxy_buffering / proxy_http_version） | https://nginx.org/en/docs/http/ngx_http_proxy_module.html | 2026-08-22 16:14 curl=200 | A |
| 8 | web.dev 官方 Codelab《使用 brotli 缩减和压缩网络载荷》（实测 225KB→61.6KB 原文已取证） | https://web.developers.google.cn/articles/codelab-text-compression-brotli （web.dev 中国镜像域，原文同源） | 2026-08-22 16:11:29 批次检索；16:18 原文取证；curl=200 | A |
| 9 | web.dev《优化 LCP》（弱网性能对策权威口径） | https://web.developers.google.cn/articles/optimize-lcp | 2026-08-22 16:17 curl=200 | A |
| 10 | Express 官方 API（res.flushHeaders） | https://expressjs.com/en/4x/api.html | 2026-08-22 16:14 curl=200 | A |
| 11 | http-party/node-http-proxy（Node 转发事实库，流式透传行为参考） | https://github.com/http-party/node-http-proxy （GitHub API 核实：14,130★，pushed 2026-08-21） | 2026-08-22 16:11:29 API 实测 | B |

---

## 课题2：SPA 桌面应用移动化的成熟开源方案

### 2.1 候选项目核实表（GitHub API 逐仓实测，非搜索摘要转述）

**实测时刻**：2026-08-22 16:11:29 ~ 16:13 +08:00，`api.github.com/repos/*` 逐仓请求。

| 项目 | 模式 | Stars（实测） | 最近 push | 归档 | 适用性评级 |
|---|---|---|---|---|---|
| [avwo/whistle](https://github.com/avwo/whistle) | 调试代理：规则化 UA 改写（`ua` 规则）+ 响应内容注入（`res` 规则），不改目标站源码 | **15,662** | 2026-08-20（2 天前） | 否 | **★★★★★ 首选** |
| [mitmproxy/mitmproxy](https://github.com/mitmproxy/mitmproxy) | TLS 拦截代理，Python addon 脚本改写响应/注入 HTML | **44,775** | 2026-08-21 | 否 | ★★★☆（需写 Python addon，能力上限最高） |
| [BrowserSync/browser-sync](https://github.com/BrowserSync/browser-sync) | proxy 模式：代理现有站点并自动注入 snippet（JS/CSS） | **12,290** | 2026-05-09（约 3.5 个月前） | 否 | ★★★（模式参考价值大于直接采用） |
| [openresty/openresty](https://github.com/openresty/openresty) | nginx+LuaJIT 平台，生产级 body 改写/UA 分流 | **14,008** | 2026-08-14 | 否 | ★★★（运维成本高，适合已有 OpenResty 栈） |
| nginx 官方 [ngx_http_sub_module](https://nginx.org/en/docs/http/ngx_http_sub_module.html) | `sub_filter` 响应体替换（官方内置模块，无需第三方） | 官方内置 | — | — | ★★★（轻量，但改 HTML 需处理压缩响应前提，见附录B-3） |
| [pwa-builder/PWABuilder](https://github.com/pwa-builder/PWABuilder) | PWA 生成器/打包壳（注意：已从 microsoft org 迁至 pwa-builder org） | **3,730** | 2026-08-19 | 否 | ★★（需站点具备 manifest，DSH GUI 未定制 manifest，收益有限） |
| [GoogleChromeLabs/bubblewrap](https://github.com/GoogleChromeLabs/bubblewrap) | TWA（Trusted Web Activity）Android 打包 CLI | **3,067** | 2026-07-31 | 否 | ★★（同上，且只解决"装进手机"，不解决适配） |
| [ionic-team/capacitor](https://github.com/ionic-team/capacitor) | WebView 原生壳（可 `server.url` 指向远程站点） | **16,365** | 2026-08-20 | 否 | ★★（壳层方案，不解决网页本身适配） |
| [faisalman/ua-parser-js](https://github.com/faisalman/ua-parser-js) | UA 解析事实标准库 | **10,180** | 2026-08-20 | 否 | 组件级（网关 UA 分流时选用） |
| [serbanghita/Mobile-Detect](https://github.com/serbanghita/Mobile-Detect) | PHP UA 检测库 | **10,680** | 2026-08-11 | 否 | ✕ 不适用（PHP 栈） |
| [http-party/node-http-proxy](https://github.com/http-party/node-http-proxy) | Node 转发库（与 DSH 网关同类，行为参考） | **14,130** | 2026-08-21 | 否 | 参考实现 |

### 2.2 结论与建议

**关键前提（继承 Beta 已考证事实）**：DSH GUI 官方自带完整窄屏响应式（JS 断点 1024px + 38 个插件 @media），注入层 v1 已撤除（git 23663bd）。因此本课题方案定位为**备选增强**，而非必需项。

**推荐排序**：
1. **首选：不引入任何新组件**（当前事实下官方响应式已够用）——零成本零风险。
2. **备选首选 whistle**（若未来确需 UA 分流/注入补丁）：规则化配置（非编程）、中文文档生态、活跃维护（pushed 2026-08-20），`ua` 规则改 UA + `res` 规则注入 CSS/JS 均为声明式规则，落地成本最低。官方规则文档：[whistle.gitbook.io/project/rules/ua](https://whistle.gitbook.io/project/rules/ua)、[whistle.gitbook.io/project/rules/res](https://whistle.gitbook.io/project/rules/res)（均 curl=200）。
3. **轻量原生路线**：若网关本就是 Node，UA 判断用 ua-parser-js + 响应注入用课题1的流式管道（解压→sub_filter 式替换→重压），不新增进程。
4. PWA/壳类（PWABuilder/bubblewrap/capacitor）：只解决"手机上装个图标"，不解决窄屏适配，且 DSH GUI 无 manifest 定制，**现阶段不推荐**。

### 2.3 来源清单

| # | 来源 | 链接 | 检索/验证时刻 (+08:00) | 可信度 |
|---|---|---|---|---|
| 1 | GitHub REST API 逐仓实测（stars/pushed_at/archived 全表数据源） | https://api.github.com/repos/{owner}/{repo} | 2026-08-22 16:11:29~16:13 | A（一手实测） |
| 2 | whistle 官方文档 ua 规则 | https://whistle.gitbook.io/project/rules/ua | 2026-08-22 16:17 curl=200 | A |
| 3 | whistle 官方文档 res 规则（响应内容替换/注入） | https://whistle.gitbook.io/project/rules/res | 2026-08-22 16:16 curl=200 | A |
| 4 | nginx 官方 ngx_http_sub_module（sub_filter） | https://nginx.org/en/docs/http/ngx_http_sub_module.html | 2026-08-22 16:16 curl=200 | A |
| 5 | whistle 仓库（GitHub 索引佐证，本网路 github.com 网页直连失败，数据以 API 实测为准） | https://github.com/avwo/whistle | 2026-08-22 16:10:20 搜索命中；网页 curl=000（见附录A） | B |
| 6 | Grafana k6 connectOverCDP（第三方权威对 CDP ws 端点用法的佐证，兼课题3） | https://grafana.com/docs/k6/latest/javascript-api/k6-browser/chromium/connectovercdp/ | 2026-08-22 16:10:38 搜索命中 | B |

---

## 课题3：CDP 远程调试标准流程速查（供 Alpha 队 ws://127.0.0.1:18765 bridge 对照）

### 3.1 最小可用流程（官方协议口径）

```
① 启动 Chrome（开放本地调试端口）
   chrome --remote-debugging-port=9222 --user-data-dir=/tmp/dsh-cdp

② 发现目标页（HTTP 端点，非 ws）
   GET http://127.0.0.1:9222/json/list
   → 返回 target 列表，取每项的 targetId 与 webSocketDebuggerUrl
   GET http://127.0.0.1:9222/json/version
   → 返回 browser 级 WebSocket 端点（Browser.attachToTarget 用）

③ 连接页面级 ws
   ws://127.0.0.1:9222/devtools/page/<targetId>

④ 移动视口模拟（Emulation 域）
   → {"id":1,"method":"Emulation.setDeviceMetricsOverride","params":{
        "width":390, "height":844, "deviceScaleFactor":3,
        "mobile":true,
        "screenOrientation":{"type":"portraitPrimary","angle":0}}}
   （width/height/deviceScaleFactor/mobile/scale/screenOrientation 为官方参数；
     390×844@3x 为 iPhone 12/13/14 逻辑分辨率示例值）
   恢复桌面视口：{"method":"Emulation.clearDeviceMetricsOverride"}

⑤ 开启事件域监听
   → {"id":2,"method":"Runtime.enable"}
   → {"id":3,"method":"Network.enable"}
   （Network.enable 官方可选参数：maxTotalBufferSize / maxResourceBufferSize / maxPostDataSize）

⑥ 监听事件（JSON-RPC 通知，无 id 字段）
   控制台：Runtime.consoleAPICalled / Runtime.exceptionThrown
   网络：Network.requestWillBeSent / Network.responseReceived /
         Network.loadingFinished / Network.loadingFailed

⑦ 页面内执行 JS（探针/取值）
   → {"id":4,"method":"Runtime.evaluate","params":{
        "expression":"document.title","returnByValue":true}}
```

**对 Alpha 队 bridge 的对照要点**：
- Alpha 队 bridge 监听 `ws://127.0.0.1:18765` 是其自身服务端口；对 Chrome 侧应另连 CDP 端口（如 9222）的 `/devtools/page/<targetId>`，两条 ws 链路在 bridge 内做消息桥接。
- 每条 CDP 命令需自增 `id`，响应以同 `id` 回来；事件报文无 `id`，靠 `method` 字段分发。
- `Emulation.setDeviceMetricsOverride` 是**页面级**（page target）命令；若连 browser 级 ws 需先 `Target.attachToTarget`（flatten 模式）再路由到 sessionId。

### 3.2 来源清单

| # | 来源 | 链接 | 检索/验证时刻 (+08:00) | 可信度 |
|---|---|---|---|---|
| 1 | CDP 官方协议库 Emulation 域（setDeviceMetricsOverride / clearDeviceMetricsOverride 参数定义） | https://chromedevtools.github.io/devtools-protocol/tot/Emulation/ | 2026-08-22 16:09:43 搜索命中（1-2 版本）；16:14 tot 版 curl=200 | A（官方一手） |
| 2 | CDP 官方协议库 Network 域（enable 参数与事件全集） | https://chromedevtools.github.io/devtools-protocol/tot/Network/ | 2026-08-22 16:10:20 搜索命中；16:14 curl=200 | A |
| 3 | CDP 官方协议库 Runtime 域（enable/evaluate/consoleAPICalled） | https://chromedevtools.github.io/devtools-protocol/tot/Runtime/ | 2026-08-22 16:15 重试 curl=200 | A |
| 4 | Chrome for Developers 官方《Access local servers and Chrome instances with port forwarding》（remote-debugging 文档树） | https://developer.chrome.com/docs/devtools/remote-debugging/local-server | 2026-08-22 16:09:43 搜索命中（标题+URL 经 Google 索引证实）；**本网路直连 curl=000，未能抓取正文 → 内容细节以来源1-3官方协议库为准** | B（存在性证实，正文待证） |
| 5 | Grafana k6 官方 connectOverCDP 文档（ws 端点连接用法的第三方权威佐证） | https://grafana.com/docs/k6/latest/javascript-api/k6-browser/chromium/connectovercdp/ | 2026-08-22 16:10:38 搜索命中 | B |
| 6 | Chromium devtools-frontend 源码内协议定义（browser_protocol.pdl） | https://chromium.googlesource.com/devtools/devtools-frontend/+/907dfdffa300ba5580da7eef717930396d763b4e/third_party/blink/public/devtools_protocol/browser_protocol.pdl | 2026-08-22 16:09:43 搜索命中 | A（源码级） |

---

## 附录A：来源可达性验证记录

验证方式：`curl -sL -o /dev/null -w "%{http_code}"`，时刻 2026-08-22 16:13~16:17 +08:00。

| 结果 | URL | 说明 |
|---|---|---|
| 200 | nodejs.org/api/http.html（含 #new-agentoptions 锚点） | ✅ |
| 200 | nodejs.org/api/http2.html | ✅ |
| 200 | undici.nodejs.org/ 与 /api/H2CClient | ✅ |
| 200 | developer.mozilla.org（Accept-Encoding / HTTP Compression） | ✅ |
| 200 | nginx.org（ngx_http_proxy_module / ngx_http_sub_module） | ✅ |
| 200 | web.developers.google.cn（brotli codelab / optimize-lcp） | ✅（web.dev 中国镜像域；web.dev 主站在本网路 curl=000，内容同源） |
| 200 | chromedevtools.github.io（tot/Emulation、tot/Network、tot/Runtime） | ✅ |
| 200 | expressjs.com/en/4x/api.html | ✅ |
| 200 | whistle.gitbook.io（/project/、rules/res、rules/ua） | ✅ |
| 000 | developer.chrome.com/docs/devtools/remote-debugging（含 local-server 子页） | ⚠️ 本网路直连失败；页面存在性经 2026-08-22 16:09:43 web_search 索引证实，正文未抓取，相关结论已标注待证 |
| 000 | github.com 网页站 | ⚠️ 本网路直连失败；**仓库数据全部改经 api.github.com 实测**（API 正常，rate limit 余量 46/60），不受影响 |

## 附录B：待证清单（单源/未原文取证观点，引用需谨慎）

| # | 观点 | 现状 | 建议 |
|---|---|---|---|
| 1 | "Node.js v19 起全局 http agent 默认开启 keepAlive" | 本次仅取证到官方文档存在 keepAlive 选项及 v18 选项历史，**未抓到默认值变更原文** | 若依赖该默认行为，显式传 `new Agent({keepAlive:true})`，不依赖默认值（本报告建议已如此） |
| 2 | "Brotli 比 gzip 再省约 15~25%" | 已取证原文仅到"Brotli 进一步减小体积"+gzip 实测 225KB→61.6KB；**具体百分比为社区通行口径，未在官方页原文出现** | 落地时以自身流量 A/B 实测为准 |
| 3 | "nginx sub_filter 只对未压缩响应生效（需 `proxy_set_header Accept-Encoding ""`）" | 官方 sub_module 页本次**未抓到压缩相关原句**，为社区通行认知 | 采用 sub_filter 路线前先在目标 nginx 版本实测；或直接采用课题1"透传不碰 body"路线规避该问题 |
| 4 | developer.chrome.com remote-debugging 文档正文细节 | 存在性证实（搜索索引），正文未抓取（本网路 000） | CDP 命令细节一律以 chromedevtools.github.io 官方协议库（本报告来源1-3）为准 |

## 附录C：执行留痕

- 检索批次时间戳（+08:00）：批次1 16:08:57｜批次2 16:09:43｜批次3 16:10:20｜批次4 16:10:38｜GitHub API 实测 16:11:29~16:13｜URL 验证 16:13~16:17｜原文取证 16:17~16:19
- 工具使用：web_search ×6（每批 4 查询）、bash curl（GitHub API 14 次、URL 验证 26 次、原文取证 3 次）
- 同目录既有文件：`BETA_FRONTEND_FACTS.md`（Beta 前端考证，本报告课题2 结论与其衔接，未改动）

---
*Gamma-2 调研完毕。2026-08-22 16:20 +08:00 前后落盘。*
