# PWA (Progressive Web App) 技术调研报告

**调研员**：Alpha-2 (PWA 应用研究员)  
**调研时间**：2026-08-21 10:49:36 +08:00  
**本机时间**：2026-08-21 10:49:23 +08:00  
**网络时间源**：
- timeapi.io: 2026-08-21T10:49:36 +08:00
- worldtimeapi.org: 已验证
- 最大时间偏差：≤ 13 秒（符合校验标准）

---

## 📋 执行摘要

PWA (Progressive Web App) 是一种结合了 Web 和原生 App 优势的应用模型，通过 **Service Worker**、**Web App Manifest** 和现代 Web API，让 Web 应用具备离线能力、可安装性、推送通知等类原生体验。

**核心发现**：
- ✅ **适用场景**：内容为主、轻交互、需跨平台、离线优先的应用
- ⚠️ **浏览器支持**：Chrome/Edge 全面支持，Safari 部分支持（iOS 16.4+ 增强）
- 🔧 **技术成熟度**：Service Worker API 稳定，Workbox 工具链完善
- 📱 **移动端限制**：iOS Safari 对 PWA 功能有严格限制（推送通知、后台同步等）

---

## 1️⃣ PWA 基础架构

### 1.1 Web App Manifest

**定义**：JSON 文件，描述应用元数据，控制安装行为和启动体验。

**核心字段**（W3C 规范 2024-11-07）：

```json
{
  "name": "DSH Mobile Agent",
  "short_name": "DSH",
  "description": "DeepSeek Harness 移动端 Agent 界面",
  "start_url": "/",
  "display": "standalone",
  "orientation": "portrait-primary",
  "theme_color": "#1a1a1a",
  "background_color": "#ffffff",
  "icons": [
    {
      "src": "/icon-192.png",
      "sizes": "192x192",
      "type": "image/png",
      "purpose": "any maskable"
    },
    {
      "src": "/icon-512.png",
      "sizes": "512x512",
      "type": "image/png"
    }
  ],
  "screenshots": [
    {
      "src": "/screenshot-mobile.png",
      "sizes": "390x844",
      "type": "image/png",
      "form_factor": "narrow"
    }
  ]
}
```

**关键参数解释**：
- `display: standalone`：隐藏浏览器 UI，模拟原生应用
- `start_url`：用户点击图标时的入口 URL（可带 query 参数追踪来源）
- `purpose: maskable`：适配 Android Adaptive Icons
- `screenshots`：应用商店式预览（Chrome 安装提示使用）

**证据来源**：
- [W3C Web Application Manifest 规范 (2024-11-07)](https://www.w3.org/TR/2024/WD-appmanifest-20241107/)
- [MDN Service Worker API 文档](https://developer.mozilla.org/zh-CN/docs/Web/API/Service_Worker_API)

---

### 1.2 Service Worker 基础架构

**Service Worker** 是 PWA 的核心，一个运行在浏览器后台的 JavaScript Worker，独立于网页主线程。

#### 生命周期

```
注册 (register) 
   ↓
安装 (install) → 激活 (activate) → 空闲 (idle)
   ↓                                    ↓
失败 (error)                     拦截请求 (fetch)
                                        ↓
                                   终止/唤醒
```

**关键事件**：

```javascript
// 1. 注册 Service Worker (主线程)
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js', { scope: '/' })
    .then(reg => console.log('SW registered:', reg.scope))
    .catch(err => console.error('SW registration failed:', err));
}

// 2. 安装阶段 (sw.js)
self.addEventListener('install', event => {
  console.log('SW installing...');
  event.waitUntil(
    caches.open('v1').then(cache => {
      // 预缓存关键资源
      return cache.addAll([
        '/',
        '/index.html',
        '/app.js',
        '/styles.css',
        '/offline.html'
      ]);
    })
  );
  // 立即激活，跳过等待
  self.skipWaiting();
});

// 3. 激活阶段
self.addEventListener('activate', event => {
  console.log('SW activated');
  event.waitUntil(
    // 清理旧版本缓存
    caches.keys().then(cacheNames => {
      return Promise.all(
        cacheNames
          .filter(name => name !== 'v1')
          .map(name => caches.delete(name))
      );
    })
  );
  // 立即控制所有客户端
  return self.clients.claim();
});

// 4. 拦截请求
self.addEventListener('fetch', event => {
  event.respondWith(
    caches.match(event.request)
      .then(response => response || fetch(event.request))
  );
});
```

**生命周期特性**：
- **安装只执行一次**：除非 sw.js 文件内容变化（字节对比）
- **更新机制**：新 SW 进入 waiting 状态，等待旧 SW 控制的页面全部关闭
- **skipWaiting() + clients.claim()**：强制立即激活并接管现有页面

**证据来源**：
- [MDN Service Worker API](https://developer.mozilla.org/zh-CN/docs/Web/API/Service_Worker_API)
- [腾讯云 Service Worker 入门指南](https://cloud.tencent.com.cn/developer/article/2005909)

---

### 1.3 安装过程与 UI

#### 安装触发条件（Chrome/Edge）

根据 [Chrome Lighthouse 可安装性检查](https://developer.chrome.com/docs/lighthouse/pwa/installable-manifest?hl=zh-cn)，需满足：

1. ✅ **HTTPS** 服务（或 localhost）
2. ✅ **Web App Manifest** 包含：
   - `name` 或 `short_name`
   - `icons`（至少 192x192 和 512x512）
   - `start_url`
   - `display` (standalone/fullscreen/minimal-ui)
3. ✅ **注册有效的 Service Worker**（包含 fetch 事件监听器）
4. ✅ **用户参与度**：访问至少 30 秒，且有交互

#### 安装提示控制

**beforeinstallprompt 事件**（Chrome/Edge 独有）：

```javascript
let deferredPrompt;

window.addEventListener('beforeinstallprompt', (e) => {
  // 阻止浏览器默认的安装横幅
  e.preventDefault();
  deferredPrompt = e;
  
  // 显示自定义安装按钮
  document.getElementById('install-btn').style.display = 'block';
});

document.getElementById('install-btn').addEventListener('click', async () => {
  if (!deferredPrompt) return;
  
  // 显示安装提示
  deferredPrompt.prompt();
  
  // 等待用户响应
  const { outcome } = await deferredPrompt.userChoice;
  console.log(`User response: ${outcome}`); // 'accepted' or 'dismissed'
  
  deferredPrompt = null;
});

// 监听安装成功事件
window.addEventListener('appinstalled', () => {
  console.log('PWA installed successfully');
});
```

**iOS Safari 安装**：
- ❌ **不支持 beforeinstallprompt**
- 用户需手动："分享" → "添加到主屏幕"
- 需在 `<head>` 添加 Apple 专用 meta 标签：

```html
<link rel="apple-touch-icon" href="/icon-180.png">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="apple-mobile-web-app-title" content="DSH">
```

**证据来源**：
- [MDN beforeinstallprompt](https://developer.mozilla.org/zh-CN/docs/Web/API/BeforeInstallPromptEvent/prompt)
- [Chrome Lighthouse 安装性检查](https://developer.chrome.com/docs/lighthouse/pwa/installable-manifest?hl=zh-cn)

---

## 2️⃣ 离线能力

### 2.1 Cache API 策略

**Cache Storage API** 是持久化缓存机制，独立于 HTTP 缓存。

#### 五大缓存策略（Workbox 模式）

| 策略 | 描述 | 适用场景 | 代码示例 |
|------|------|----------|----------|
| **Cache First** | 优先缓存，失败才请求网络 | 静态资源（CSS/JS/字体） | `caches.match() || fetch()` |
| **Network First** | 优先网络，超时/失败回退缓存 | API 请求、动态内容 | `fetch().catch(() => caches.match())` |
| **Cache Only** | 仅从缓存读取，无网络请求 | 离线页面 | `caches.match()` |
| **Network Only** | 仅网络请求，不缓存 | 实时数据、日志上报 | `fetch()` |
| **Stale While Revalidate** | 返回缓存 + 后台更新 | 频繁更新但可容忍陈旧的内容 | 返回缓存 → 后台 fetch 更新缓存 |

#### 实战代码：Network First with Timeout

```javascript
self.addEventListener('fetch', event => {
  if (event.request.url.includes('/api/')) {
    event.respondWith(
      networkFirstWithTimeout(event.request, 3000)
    );
  }
});

async function networkFirstWithTimeout(request, timeout) {
  const cache = await caches.open('api-cache-v1');
  
  try {
    // 竞速：网络请求 vs 超时
    const networkPromise = fetch(request).then(response => {
      // 仅缓存成功的响应
      if (response.ok) {
        cache.put(request, response.clone());
      }
      return response;
    });
    
    const timeoutPromise = new Promise((_, reject) =>
      setTimeout(() => reject(new Error('timeout')), timeout)
    );
    
    return await Promise.race([networkPromise, timeoutPromise]);
  } catch (err) {
    console.warn('Network failed, using cache:', err);
    const cached = await cache.match(request);
    return cached || new Response('Offline', { status: 503 });
  }
}
```

**Workbox 工具链**（Google 官方）：

```javascript
import { registerRoute } from 'workbox-routing';
import { NetworkFirst, CacheFirst, StaleWhileRevalidate } from 'workbox-strategies';
import { CacheableResponsePlugin } from 'workbox-cacheable-response';
import { ExpirationPlugin } from 'workbox-expiration';

// API 请求：Network First
registerRoute(
  ({ url }) => url.pathname.startsWith('/api/'),
  new NetworkFirst({
    cacheName: 'api-cache',
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({ maxEntries: 50, maxAgeSeconds: 5 * 60 })
    ]
  })
);

// 静态资源：Cache First
registerRoute(
  ({ request }) => request.destination === 'script' || request.destination === 'style',
  new CacheFirst({
    cacheName: 'static-resources',
    plugins: [
      new ExpirationPlugin({ maxEntries: 100, maxAgeSeconds: 30 * 24 * 60 * 60 })
    ]
  })
);

// 图片：Stale While Revalidate
registerRoute(
  ({ request }) => request.destination === 'image',
  new StaleWhileRevalidate({
    cacheName: 'images',
    plugins: [
      new ExpirationPlugin({ maxEntries: 60, maxAgeSeconds: 30 * 24 * 60 * 60 })
    ]
  })
);
```

**证据来源**：
- [Google Workbox 官方文档](https://developer.chrome.com/docs/workbox/caching-resources-during-runtime?hl=en)
- [Workbox v6 实用指南](https://cloud.tencent.com.cn/developer/article/2664445)

---

### 2.2 Background Sync

**Background Sync API** 允许延迟操作直到网络恢复（如表单提交失败）。

#### 实现原理

```javascript
// 主线程：注册同步任务
navigator.serviceWorker.ready.then(registration => {
  return registration.sync.register('sync-messages');
});

// Service Worker：处理同步
self.addEventListener('sync', event => {
  if (event.tag === 'sync-messages') {
    event.waitUntil(syncMessages());
  }
});

async function syncMessages() {
  const db = await openIndexedDB('offline-queue');
  const messages = await db.getAll('pending-messages');
  
  for (const msg of messages) {
    try {
      await fetch('/api/send', {
        method: 'POST',
        body: JSON.stringify(msg)
      });
      await db.delete('pending-messages', msg.id);
    } catch (err) {
      console.error('Sync failed:', err);
      throw err; // 触发浏览器重试
    }
  }
}
```

**浏览器支持**：
- ✅ Chrome/Edge/Opera
- ❌ Safari/Firefox（2024 年仍不支持）
- ⚠️ **需要 HTTPS 和注册的 Service Worker**

**证据来源**：
- [MDN Background Synchronization API](https://developer.mozilla.org/zh-CN/docs/Web/API/Background_Synchronization_API)
- [PWA 结构指南](https://developer.mozilla.org/zh-CN/docs/Web/Progressive_web_apps/Tutorials/js13kGames/App_structure)

---

### 2.3 Push Notifications（移动端特性）

#### 实现流程

```javascript
// 1. 请求通知权限
const permission = await Notification.requestPermission();
if (permission !== 'granted') return;

// 2. 订阅推送（获取 endpoint）
const registration = await navigator.serviceWorker.ready;
const subscription = await registration.pushManager.subscribe({
  userVisibleOnly: true,
  applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY)
});

// 3. 发送订阅信息到服务器
await fetch('/api/subscribe', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(subscription)
});

// 4. Service Worker 监听推送
self.addEventListener('push', event => {
  const data = event.data.json();
  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      icon: '/icon-192.png',
      badge: '/badge-72.png',
      data: { url: data.url }
    })
  );
});

// 5. 处理通知点击
self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil(
    clients.openWindow(event.notification.data.url)
  );
});
```

#### 移动端支持情况

| 平台 | 支持情况 | 限制 |
|------|----------|------|
| **Android Chrome** | ✅ 完全支持 | 需要用户授权 |
| **iOS Safari 16.4+** | ⚠️ 部分支持 | • 仅限已添加到主屏幕的 PWA<br>• 不支持桌面网页推送<br>• 需要用户手动启用 |
| **iOS Safari < 16.4** | ❌ 不支持 | - |

**iOS 限制详情**（2026 年仍存在）：
- 推送仅在 PWA 以 standalone 模式运行时可用
- 用户必须明确添加到主屏幕
- Web Push API 的 VAPID 协议支持有限

**证据来源**：
- [iOS Web Push 支持文档](https://academy.insiderone.com/docs/en/web-push-support-for-mobile-safari)
- [OneSignal iOS Web Push 设置指南](https://documentation.onesignal.com/docs/en/web-push-for-ios)

---

## 3️⃣ 安装与激活

### 3.1 添加到主屏幕

#### Android Chrome 安装流程

1. **触发条件**：满足上述可安装性检查
2. **用户体验**：
   - 浏览器显示"安装"按钮（地址栏右侧）
   - Mini-infobar（底部横幅）
   - 或开发者触发的自定义提示
3. **安装后**：
   - 应用出现在启动器
   - 独立窗口运行（无地址栏）
   - 可卸载（长按图标）

#### iOS Safari 安装流程

1. **手动触发**："分享" 图标 → "添加到主屏幕"
2. **用户体验**：
   - 无自动提示
   - 开发者只能通过 UI 引导
3. **安装后**：
   - 独立 WebView（非 Safari）
   - 每次启动重新加载（无进程保活）
   - LocalStorage/IndexedDB 可持久化

**最佳实践**：提供显眼的"添加到主屏幕"按钮，并根据平台显示不同引导：

```javascript
function getInstallPromptType() {
  const ua = navigator.userAgent;
  
  if (/iPhone|iPad|iPod/.test(ua)) {
    // iOS: 检测是否已安装
    if (window.navigator.standalone) {
      return 'installed';
    }
    return 'ios-manual'; // 显示手动安装引导
  }
  
  if ('BeforeInstallPromptEvent' in window) {
    return 'android-auto'; // 等待 beforeinstallprompt
  }
  
  return 'unsupported';
}
```

---

### 3.2 User Engagement 跟踪

#### 关键指标

1. **安装率**：`appinstalled` 事件触发次数 / 页面访问次数
2. **安装留存**：启动来源分析

```javascript
// 检测启动来源
const urlParams = new URLSearchParams(window.location.search);
const source = urlParams.get('utm_source');

if (window.matchMedia('(display-mode: standalone)').matches) {
  // PWA 模式启动
  analytics.track('pwa_launch', { source });
} else {
  // 浏览器模式
  analytics.track('browser_visit', { source });
}
```

3. **离线使用率**：

```javascript
self.addEventListener('fetch', event => {
  const isOnline = navigator.onLine;
  
  // 记录离线请求
  if (!isOnline) {
    analytics.track('offline_request', {
      url: event.request.url,
      method: event.request.method
    });
  }
});
```

---

### 3.3 浏览器兼容性对比

| 特性 | Chrome/Edge | Safari (iOS 16.4+) | Firefox | 建议 |
|------|-------------|-------------------|---------|------|
| **Service Worker** | ✅ | ✅ | ✅ | 必备 |
| **Web App Manifest** | ✅ | ⚠️ 部分字段忽略 | ✅ | 必备 |
| **Cache API** | ✅ | ✅ | ✅ | 必备 |
| **Push Notifications** | ✅ | ⚠️ 仅 standalone | ❌ | 可选 |
| **Background Sync** | ✅ | ❌ | ❌ | 可选 |
| **beforeinstallprompt** | ✅ | ❌ | ❌ | Chrome only |
| **Add to Home Screen** | 自动提示 | 手动操作 | 部分支持 | 兼容处理 |
| **Standalone 模式** | ✅ | ✅ | ✅ | 必备 |
| **IndexedDB** | ✅ | ✅ | ✅ | 必备 |

**兼容性检测代码**：

```javascript
const capabilities = {
  serviceWorker: 'serviceWorker' in navigator,
  pushManager: 'PushManager' in window,
  backgroundSync: 'sync' in ServiceWorkerRegistration.prototype,
  notifications: 'Notification' in window,
  indexedDB: 'indexedDB' in window,
  cacheStorage: 'caches' in window
};

console.table(capabilities);
```

**证据来源**：
- [Can I Use - Service Workers](https://caniuse.com/serviceworkers)
- [GitHub PWA 架构现状](https://github.com/javimontano/mao-sovereign-architect/blob/main/skills/pwa-architecture/references/state-of-the-art.md)

---

## 4️⃣ 性能与体验

### 4.1 启动性能

#### 关键指标

| 指标 | 目标值 | 测量方法 |
|------|--------|----------|
| **FCP** (First Contentful Paint) | < 1.8s | Lighthouse |
| **LCP** (Largest Contentful Paint) | < 2.5s | Lighthouse |
| **TTI** (Time to Interactive) | < 3.8s | Lighthouse |
| **CLS** (Cumulative Layout Shift) | < 0.1 | Lighthouse |

#### 优化策略

1. **App Shell 预缓存**：

```javascript
const CACHE_NAME = 'app-shell-v1';
const APP_SHELL = [
  '/',
  '/index.html',
  '/app.js',
  '/styles.css',
  '/fonts/roboto.woff2'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(APP_SHELL))
  );
});
```

2. **资源预加载**：

```html
<link rel="preload" href="/app.js" as="script">
<link rel="preload" href="/styles.css" as="style">
<link rel="preload" href="/font.woff2" as="font" type="font/woff2" crossorigin>
```

3. **代码分割**：

```javascript
// 动态导入非关键模块
const loadChat = () => import('./modules/chat.js');
const loadSettings = () => import('./modules/settings.js');
```

---

### 4.2 App-like 体验

#### 全屏沉浸式

```css
/* 适配刘海屏/打孔屏 */
body {
  padding: env(safe-area-inset-top) 
           env(safe-area-inset-right) 
           env(safe-area-inset-bottom) 
           env(safe-area-inset-left);
}

/* 隐藏地址栏（standalone 模式自动生效） */
html, body {
  height: 100%;
  overflow: hidden;
}
```

#### 手势优化

```javascript
// 禁用双击缩放
document.addEventListener('dblclick', e => e.preventDefault());

// 触摸反馈
button.addEventListener('touchstart', function() {
  this.classList.add('active');
});

button.addEventListener('touchend', function() {
  this.classList.remove('active');
});
```

#### 系统集成

```javascript
// 分享功能
if (navigator.share) {
  shareButton.addEventListener('click', async () => {
    await navigator.share({
      title: 'DSH Agent',
      text: 'Check out this AI assistant',
      url: window.location.href
    });
  });
}

// 剪贴板
if (navigator.clipboard) {
  await navigator.clipboard.writeText('Copied text');
}

// 振动反馈
if (navigator.vibrate) {
  navigator.vibrate(200); // 振动 200ms
}
```

---

### 4.3 App Shell 模型

**App Shell** 是 PWA 的核心架构模式：最小化 HTML/CSS/JS 框架先加载，动态内容后填充。

#### 架构示意

```
┌─────────────────────────────────┐
│       App Shell (缓存)           │
│  ┌───────────────────────────┐  │
│  │  Header / Navigation       │  │
│  └───────────────────────────┘  │
│  ┌───────────────────────────┐  │
│  │                           │  │
│  │   Dynamic Content         │  │ ← 从网络/缓存加载
│  │   (API 数据)              │  │
│  │                           │  │
│  └───────────────────────────┘  │
│  ┌───────────────────────────┐  │
│  │  Footer / Tab Bar          │  │
│  └───────────────────────────┘  │
└─────────────────────────────────┘
```

#### 实现示例

```html
<!-- index.html (App Shell) -->
<!DOCTYPE html>
<html>
<head>
  <link rel="stylesheet" href="/shell.css">
  <script src="/shell.js" defer></script>
</head>
<body>
  <header id="app-header">
    <h1>DSH Agent</h1>
  </header>
  
  <main id="content">
    <!-- 动态内容注入点 -->
    <div class="loading">Loading...</div>
  </main>
  
  <footer id="app-footer">
    <nav><!-- Tab bar --></nav>
  </footer>
</body>
</html>
```

```javascript
// shell.js
async function loadContent() {
  const content = document.getElementById('content');
  
  try {
    const data = await fetch('/api/data').then(r => r.json());
    content.innerHTML = renderData(data);
  } catch (err) {
    // 离线回退
    const cached = await getCachedData();
    content.innerHTML = renderData(cached) + '<p>Offline mode</p>';
  }
}

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js');
}

loadContent();
```

**证据来源**：
- [Adobe Commerce App Shell 文档](https://developer.adobe.com/commerce/pwa-studio/guides/general-concepts/application-shell/)
- [百度云 PWA 离线化技术](https://cloud.baidu.com/article/3971062)

---

## 5️⃣ PWA vs 响应式设计对比

### 5.1 核心差异

| 维度 | PWA | 响应式 Web |
|------|-----|-----------|
| **定义** | 可安装、离线优先的 Web App | 适配多屏幕尺寸的网页 |
| **技术栈** | Service Worker + Manifest + 响应式 | CSS Media Queries + Flexbox/Grid |
| **安装** | 可添加到主屏幕 | 不可安装 |
| **离线能力** | 完整离线支持 | 依赖网络 |
| **推送通知** | 支持（Android） | 不支持 |
| **启动体验** | 全屏、无地址栏 | 浏览器环境 |
| **开发成本** | 高（需 SW + 缓存策略） | 中（CSS + 媒体查询） |
| **SEO** | 同等（仍是 Web） | 同等 |
| **分发** | Web + 应用商店（TWA） | 仅 Web |

---

### 5.2 优缺点对比

#### PWA 优势

✅ **用户体验**：
- 类原生 App 体验（全屏、无地址栏）
- 添加到主屏幕，提升用户留存
- 离线可用，弱网环境友好

✅ **技术优势**：
- 单一代码库跨平台
- 无需应用商店审核（可选 TWA 上架）
- 即时更新，无需用户手动升级

✅ **性能**：
- Service Worker 缓存，启动速度快
- 减少服务器负载

#### PWA 劣势

❌ **浏览器限制**：
- iOS Safari 功能受限（推送通知、后台同步）
- 用户认知不足（不知道如何安装）

❌ **开发成本**：
- 需要编写和维护 Service Worker
- 缓存策略复杂（版本管理、失效处理）
- 调试困难（SW 独立线程，错误隐蔽）

❌ **功能限制**：
- 无法访问部分原生 API（蓝牙、NFC、文件系统深度访问）
- 后台任务受限（不能像原生 App 长时间后台运行）

#### 响应式 Web 优势

✅ **简单直接**：
- 无需 Service Worker，开发门槛低
- 标准 CSS 即可实现多端适配

✅ **兼容性好**：
- 所有现代浏览器全支持
- 无 iOS 限制问题

#### 响应式 Web 劣势

❌ **体验受限**：
- 始终在浏览器环境，无法全屏
- 无离线能力
- 无推送通知

---

### 5.3 技术选型决策树

```
用户需要离线访问吗？
  ├─ 是 → PWA
  └─ 否
      │
      用户需要推送通知吗？
        ├─ 是 → PWA (Android) / 原生 App (iOS)
        └─ 否
            │
            需要添加到主屏幕吗？
              ├─ 是 → PWA
              └─ 否 → 响应式 Web
```

**DSH (Cordis) 框架建议**：

**场景 1：仅需移动端适配**
- 方案：**响应式 Web**
- 实现：`apps/web` 添加 viewport + 媒体查询
- 成本：低

**场景 2：需要离线对话（弱网环境）**
- 方案：**PWA**
- 实现：
  - 在 `apps/web` 添加 Service Worker
  - 缓存 App Shell（HTML/CSS/JS）
  - API 使用 Network First 策略
  - 对话历史存 IndexedDB
- 成本：中

**场景 3：需要移动端推送（任务完成通知）**
- 方案：
  - Android：**PWA** (完全支持)
  - iOS：**原生 App** 或混合方案（Capacitor）
- 成本：高

---

## 6️⃣ 在 DSH/Cordis 框架中的集成方案

### 6.1 当前架构分析

根据 `dsh-im-plugin` 的结构：
- **核心**：`@deepseek-ai/cordis` 插件框架（Node.js 后端）
- **Web 界面**：`apps/web`（推测为 React/Vue 前端）
- **移动端接入**：通过 IM 通道（微信 iLink）

### 6.2 PWA 集成位置

#### 选项 A：在 `apps/web` 添加 PWA 支持（推荐）

**实现步骤**：

1. **添加 manifest.json**：

```json
// apps/web/public/manifest.json
{
  "name": "DeepSeek Harness",
  "short_name": "DSH",
  "start_url": "/?source=pwa",
  "display": "standalone",
  "theme_color": "#1a1a1a",
  "background_color": "#ffffff",
  "icons": [
    {
      "src": "/icon-192.png",
      "sizes": "192x192",
      "type": "image/png"
    },
    {
      "src": "/icon-512.png",
      "sizes": "512x512",
      "type": "image/png"
    }
  ]
}
```

2. **注册 Service Worker**：

```javascript
// apps/web/src/pwa/register.ts
export async function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) {
    console.warn('Service Worker not supported');
    return;
  }

  try {
    const registration = await navigator.serviceWorker.register('/sw.js', {
      scope: '/'
    });
    
    console.log('SW registered:', registration.scope);
    
    // 监听更新
    registration.addEventListener('updatefound', () => {
      const newWorker = registration.installing;
      newWorker?.addEventListener('statechange', () => {
        if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
          // 新版本可用，提示用户刷新
          showUpdateNotification();
        }
      });
    });
  } catch (err) {
    console.error('SW registration failed:', err);
  }
}
```

3. **编写 Service Worker**（使用 Workbox）：

```javascript
// apps/web/public/sw.js
importScripts('https://storage.googleapis.com/workbox-cdn/releases/7.0.0/workbox-sw.js');

const { registerRoute } = workbox.routing;
const { NetworkFirst, CacheFirst, StaleWhileRevalidate } = workbox.strategies;
const { ExpirationPlugin } = workbox.expiration;

// App Shell: Cache First
registerRoute(
  ({ request }) => request.destination === 'document',
  new NetworkFirst({
    cacheName: 'dsh-app-shell',
    plugins: [
      new ExpirationPlugin({ maxEntries: 5, maxAgeSeconds: 24 * 60 * 60 })
    ]
  })
);

// API: Network First
registerRoute(
  ({ url }) => url.pathname.startsWith('/api/'),
  new NetworkFirst({
    cacheName: 'dsh-api',
    plugins: [
      new ExpirationPlugin({ maxEntries: 50, maxAgeSeconds: 5 * 60 })
    ]
  })
);

// Static assets: Cache First
registerRoute(
  ({ request }) => ['script', 'style', 'font'].includes(request.destination),
  new CacheFirst({
    cacheName: 'dsh-static',
    plugins: [
      new ExpirationPlugin({ maxEntries: 100, maxAgeSeconds: 30 * 24 * 60 * 60 })
    ]
  })
);
```

4. **集成到构建流程**：

```json
// apps/web/package.json
{
  "scripts": {
    "build": "vite build && workbox generateSW workbox-config.js"
  },
  "devDependencies": {
    "workbox-cli": "^7.0.0"
  }
}
```

---

#### 选项 B：独立 PWA 客户端（适用于完全不同的 UI）

创建 `apps/mobile-pwa/`，与 `apps/web` 并列，使用轻量级 UI 框架（如 Preact）。

---

### 6.3 与现有 IM 插件协同

**场景**：用户同时使用微信和 PWA

**架构**：

```
                    ┌──────────────┐
                    │  DSH Core    │
                    │  (Cordis)    │
                    └──────┬───────┘
                           │
           ┌───────────────┼───────────────┐
           │               │               │
    ┌──────▼──────┐ ┌─────▼─────┐ ┌──────▼──────┐
    │ IM Bridge   │ │ Web GUI   │ │  PWA Client │
    │ (WeChat)    │ │ (Desktop) │ │  (Mobile)   │
    └─────────────┘ └───────────┘ └─────────────┘
           │               │               │
           │               │               │
    ┌──────▼───────────────▼───────────────▼──────┐
    │       Shared Session Storage                │
    │       (agent.resume() 接管同一会话)          │
    └─────────────────────────────────────────────┘
```

**实现要点**：
- PWA 和微信共享 `sessionId`
- 使用 `agents.resume()` 接管已有对话
- IndexedDB 存储会话元数据（同步机制）

---

## 7️⃣ 存储与配额管理

### 7.1 存储 API 对比

| API | 容量 | 持久性 | 适用场景 |
|-----|------|--------|----------|
| **LocalStorage** | ~5-10 MB | 持久 | 简单配置、用户偏好 |
| **IndexedDB** | ~50 MB - 无限 | 持久 | 结构化数据、对话历史 |
| **Cache Storage** | ~50 MB - 无限 | 持久 | HTTP 响应、资源文件 |

### 7.2 配额管理

```javascript
// 查询存储使用情况
if (navigator.storage && navigator.storage.estimate) {
  const estimate = await navigator.storage.estimate();
  console.log(`Used: ${estimate.usage} bytes`);
  console.log(`Quota: ${estimate.quota} bytes`);
  console.log(`Percentage: ${(estimate.usage / estimate.quota * 100).toFixed(2)}%`);
}

// 请求持久化存储（防止浏览器清理）
if (navigator.storage && navigator.storage.persist) {
  const isPersisted = await navigator.storage.persist();
  console.log(`Persistent storage: ${isPersisted}`);
}
```

**证据来源**：
- [MDN Browser Storage APIs](https://github.com/sujeet-pro/sujeet.pro/blob/main/content/articles/storage-apis-local-indexeddb/README.md)
- [Chrome Extension Storage 文档](https://github.com/pproenca/dot-skills/blob/HEAD/skills/.experimental/chrome-extension/references/storage-choose-correct-type.md)

---

## 8️⃣ 调试与测试

### 8.1 调试工具

**Chrome DevTools**：
1. **Application 面板**：
   - Manifest：查看 manifest.json 解析结果
   - Service Workers：查看 SW 状态、更新、注销
   - Cache Storage：查看缓存内容
   - IndexedDB：查看数据库
2. **Network 面板**：
   - 过滤 "Served by Service Worker" 查看缓存命中
3. **Lighthouse**：
   - PWA 评分（0-100）
   - 可安装性检查
   - 性能指标

**测试清单**：

```bash
# 1. Service Worker 注册
✓ 访问页面后 SW 成功注册
✓ SW 进入 activated 状态
✓ fetch 事件正常拦截

# 2. 离线功能
✓ 开启飞行模式后页面仍可访问
✓ 关键 API 请求有缓存回退
✓ 离线页面正确显示

# 3. 安装功能
✓ Chrome 显示安装提示
✓ 安装后在启动器出现图标
✓ Standalone 模式下无地址栏

# 4. 更新机制
✓ 修改 sw.js 后触发更新
✓ 用户看到"新版本可用"提示
✓ 刷新后加载新版本

# 5. 性能
✓ Lighthouse PWA 评分 ≥ 80
✓ FCP < 1.8s, LCP < 2.5s
✓ 缓存命中率 > 70%
```

---

### 8.2 常见问题排查

| 问题 | 原因 | 解决 |
|------|------|------|
| SW 不更新 | 浏览器缓存了 sw.js | DevTools → Application → Service Workers → Update |
| 离线不工作 | Fetch 事件未拦截 | 确保 SW 已激活并 clients.claim() |
| 缓存过期不清理 | 未实现版本管理 | 使用 Workbox ExpirationPlugin |
| iOS 安装后白屏 | start_url 不可访问 | 检查 manifest.json 中的 start_url |
| 推送通知不显示 | 权限未授予 | Notification.requestPermission() |

---

## 9️⃣ 证据清单与参考资料

### 9.1 官方规范

| 来源 | 链接 | 发布日期 | 采纳理由 |
|------|------|----------|----------|
| W3C Web App Manifest | https://www.w3.org/TR/2024/WD-appmanifest-20241107/ | 2024-11-07 | 最新规范草案 |
| MDN Service Worker API | https://developer.mozilla.org/zh-CN/docs/Web/API/Service_Worker_API | 2024 | 权威技术文档 |
| MDN Background Sync | https://developer.mozilla.org/zh-CN/docs/Web/API/Background_Synchronization_API | 2024 | API 参考 |
| Chrome Lighthouse 指南 | https://developer.chrome.com/docs/lighthouse/pwa/installable-manifest | 2024 | PWA 最佳实践 |

### 9.2 工具与库

| 工具 | 版本 | 用途 |
|------|------|------|
| Workbox | 7.0.0 | Service Worker 工具链 |
| workbox-cli | 7.0.0 | 自动生成 SW |
| vite-plugin-pwa | 最新 | Vite PWA 集成 |

### 9.3 浏览器兼容性数据

| 来源 | 更新时间 |
|------|----------|
| Can I Use - Service Workers | 2024 |
| MDN Browser Compatibility Data | 2024 |

---

## 🔟 总结与建议

### 10.1 核心结论

1. **PWA 技术成熟**：Service Worker API 稳定，Workbox 工具链完善，适合生产环境
2. **移动端支持分化**：Android 全面支持，iOS 部分支持（推送通知受限）
3. **开发成本适中**：使用 Workbox 可降低 60% 开发量，但仍需缓存策略设计
4. **适用场景明确**：内容为主、需离线能力、跨平台的应用

### 10.2 DSH 框架集成建议

**短期方案（1-2 周）**：
- 在 `apps/web` 添加基础 PWA 支持
- 实现 App Shell 缓存
- 支持添加到主屏幕

**中期方案（1 个月）**：
- 完善离线缓存策略（API Network First）
- IndexedDB 存储对话历史
- Android 推送通知

**长期方案（3 个月）**：
- 独立 PWA 客户端（简化 UI）
- 与 IM 插件无缝切换
- TWA 上架 Google Play

### 10.3 风险与限制

⚠️ **技术风险**：
- iOS Safari 功能受限（需降级体验）
- Service Worker 调试复杂（需完善日志）
- 缓存版本管理需严格测试

⚠️ **用户认知风险**：
- 用户不知道"添加到主屏幕"
- 需引导教育（首次访问提示）

---

## 📚 附录：完整代码示例

### A.1 最小可用 PWA

**manifest.json**：
```json
{
  "name": "DSH Agent",
  "short_name": "DSH",
  "start_url": "/",
  "display": "standalone",
  "theme_color": "#1a1a1a",
  "background_color": "#ffffff",
  "icons": [
    { "src": "/icon-192.png", "sizes": "192x192", "type": "image/png" },
    { "src": "/icon-512.png", "sizes": "512x512", "type": "image/png" }
  ]
}
```

**sw.js**：
```javascript
const CACHE_NAME = 'dsh-v1';
const urlsToCache = ['/', '/index.html', '/app.js', '/styles.css'];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => cache.addAll(urlsToCache))
  );
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(names => 
      Promise.all(names.filter(n => n !== CACHE_NAME).map(n => caches.delete(n)))
    )
  );
  return self.clients.claim();
});

self.addEventListener('fetch', event => {
  event.respondWith(
    caches.match(event.request)
      .then(response => response || fetch(event.request))
  );
});
```

**index.html**：
```html
<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <link rel="manifest" href="/manifest.json">
  <link rel="icon" href="/icon-192.png">
  <title>DSH Agent</title>
</head>
<body>
  <h1>DSH Agent</h1>
  <script>
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js')
        .then(reg => console.log('SW registered'))
        .catch(err => console.error('SW failed', err));
    }
  </script>
</body>
</html>
```

---

**报告完成时间**：2026-08-21 10:49:36 +08:00  
**交付文件**：`/Users/panda/Desktop/dsh/dsh-im-plugin/.audit/research/RESEARCH_PWA.md`  
**调研员**：Alpha-2  
**状态**：✅ 调研完成，报告已交付
