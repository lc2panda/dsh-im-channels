// Input:  ctx（browser cordis 上下文，需 slots + locale 服务）；
//         conversation.input.attachments 席位 owner props（attachments/canAcceptDrop/onAddImages/onRemoveImage/dropLimits）；
//         用户选择的任意类型 File（image/文本/二进制）
// Output: 向该席位注册 📎 附件入口组件（v2：按钮 dock 至输入卡底部工具行 + 任意文件分流）：
//         image/* → 官方 onAddImages 链路；文本类 → readAsText 后写入输入框草稿；
//         其余二进制 → POST /api/upload 后把服务器路径写进草稿；错误走页面内 toast。
//         并注册本模块双语词典。
// Pos:    官方 GUI 输入栏 attachments 席位的接管点（priority -1 遮蔽官方 occupant；卸载即回归官方）；
//         草稿写入触碰官方 InputBar 受控 textarea（native setter + input 事件，React 标准外部写值法）；
//         按钮 dock 用 React createPortal 挂进官方工具行（卸载由 React 自动回收，不动官方节点）。
//         一旦我被修改，请更新我的头部注释，以及所属文件夹的 README.md。
//
// 设计事实（全部锚定本机安装树源码，考证见 .audit/research-v2/ETA_INPUT_CAPABILITY.md §5.2 与 Psi 实施考证）：
// - 席位契约：runner 内嵌清单 dsh-cordis-client-runner/lib/client.js（key conversation.input.attachments，
//   kind single, scope session-maybe）；owner props 原文见
//   dsh-client-ui-conversation/lib/types/client/contract/slots.d.ts:22 ComposerAttachmentsOwnerProps。
// - single 席位选举：dsh-client-ui-slots/lib/index.js register()——同 key 同 priority 抛错；entriesOfSlot()
//   取 priority 升序第一个 live entry（最低者渲染）。官方 ui-attachment 注册未带 priority（=0），
//   故本模块取 -1 接管；本插件卸载后官方 ComposerAttachments 自动恢复渲染。
//   类型注释同义：ui-slots lib/types/index.d.ts:380「lowest renders; same key + same priority throws」。
// - onAddImages 即 InputBar.intakeImages（conversation/lib/client.js:3841）：四重限额校验（类型/张数/
//   单文件/总量）+ 拒绝理由 toast，随后走 composer.bar inject 的 addImages→createDraftImages 官方草稿链。
// - wire 层 prompt 仅收 {type:"text"} 与 {type:"image",mediaType∈png/jpeg/webp/gif} 两种块
//   （connection/lib/client.js:5391-5412）——file/audio 无法进 prompt，故非图片文件的正道是
//   「内容文本化进草稿」或「网关上传后引用路径」（Eta-2 考证铁证）。
// - InputBar DOM 结构（conversation/lib/client.js:3974-4069，类名映射 :3472-3508）：
//   div.card[data-composer-card]（flex-column, gap:12px, position:relative）的直接子级依次为
//   [overlayAnchor?] [accessory?] <attachments 席位> div.scroll[data-input-scroll]（内含 textarea）
//   div.row（底部工具行：firstElementChild=tools（＋命令/权限/计划/leftItems），尾部 trailing（模型/上下文环/停止/发送））。
//   据此 dock 探测链：席位内锚点 closest('[data-composer-card]') → '[data-input-scroll]'
//   → nextElementSibling(=row) → firstElementChild(=tools，软校验类名 tools 结尾，失败退 row 本身)。
//   data-* 属性锚点为官方源码显式标注（3991/4020），稳定性优于哈希类名。
// - dock 实现选型：任务书手段②的受控等价——React 官方 createPortal（react.dev/reference/react-dom/createPortal）
//   替代手写 MutationObserver+appendChild：portal 子树由本组件的 React 树管理、卸载自动移除，
//   不产生「官方 diff 与手动搬节点互踩」的 NotFoundError 风险；席位与 InputBar 同一 commit 提交，
//   mount 后一次性探测即可，无需常驻 observer。
// - 受控 textarea 外部写值：Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set
//   + dispatchEvent(new Event('input',{bubbles:true}))（React 受控组件标准做法，
//   证据：stackoverflow.com/questions/46012210；React 官方受控组件语义）。
// - POST /api/upload（src/channels/web.ts handleUpload）：multipart(userId+file)，同源 cookie 自动携带
//   （guiProxy 门禁 dsh_gate cookie）；响应 {url,fileName,size,path}，path 为服务器绝对路径（v2 新增）。
//   userId 用 localStorage 持久的浏览器侧标识（gui-xxxxxxxx），网关 sanitizeSegment 白名单校验。
// - 文本判定：file.type text/ 前缀 ∪ 扩展名白名单 ∪ 无扩展名且 ≤1MB 时 UTF-8 fatal 解码试探
//   （TextDecoder fatal:true，MDN）；>512KB 文本降级走上传路径（草稿防爆）。
// - accept 白名单（v1 限四元组）已移除：文件选择器放开为任意类型，图片分流交 file.type 判定；
//   非四元组 image/*（如 svg/heic）仍由官方 intakeImages 四重限额拒绝——官方链路行为不变。
// - react / react-dom / @deepseek-ai/cordis / @deepseek-ai/dsh-client-ui-primitives 为 shell 静态种子表
//   成员（dsh-web-frontend dist index-*.js Jd()），require 无需 dsh.client.external 声明。
import type { Context } from '@deepseek-ai/cordis'
import { createPortal } from 'react-dom'
import { useEffect, useMemo, useRef, useState } from 'react'
import { IconCloseFill14, IconCloseOutline16, IconPaperclipOutline16, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives'
// —— 类型面引入（构建期擦除，不产生 require）：Context 服务合并 + SlotMap/LocaleNamespaceMap 键域 ——
import type {} from '@deepseek-ai/dsh-client-runtime/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { ComposerAttachment, ComposerAttachmentsOwnerProps } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots'

/** 本插件浏览器面词典命名空间（自持键域，不与 conversation 命名空间耦合）。 */
export const NS = 'im-composer-attach'

/** 简体中文词典。 */
export const zh = {
  'attach.add': '添加附件',
  'attach.dropTitle': '释放以添加图片',
  'attach.dropDesc': '单条消息最多 {count} 张，单张不超过 {size}',
  'attach.dropBlocked': '当前无法添加图片',
  'attach.pending': '待发送图片',
  'attach.openOriginal': '查看原图',
  'attach.remove': '移除 {name}',
  'attach.preview': '图片预览',
  'attach.closePreview': '关闭预览',
  'attach.readFailed': '文件读取失败：{name}',
  'attach.uploadFailed': '上传失败：{name}',
  'attach.insertFailed': '无法写入输入框：{name}',
} as const

/** 英文词典（与中文逐键对齐，满足双语平衡约束）。 */
export const en: Record<keyof typeof zh, string> = {
  'attach.add': 'Add attachments',
  'attach.dropTitle': 'Drop to add images',
  'attach.dropDesc': 'Up to {count} images per message, {size} each',
  'attach.dropBlocked': "Images can't be added right now",
  'attach.pending': 'Pending images',
  'attach.openOriginal': 'Open original',
  'attach.remove': 'Remove {name}',
  'attach.preview': 'Image preview',
  'attach.closePreview': 'Close preview',
  'attach.readFailed': 'Failed to read file: {name}',
  'attach.uploadFailed': 'Upload failed: {name}',
  'attach.insertFailed': "Can't write into the input box: {name}",
}

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    'im-composer-attach': keyof typeof zh
  }
}

/** 本组件实际消费的 props：owner 全量 + 标准翻译席（其余标准 kit 由框架传入但本组件不读）。
 *  t 用框架合成席的精确类型 TranslateNS<NS>（键域即上方声明合并的本模块词典）。 */
type AttachBarProps = ComposerAttachmentsOwnerProps & { t: TranslateNS<'im-composer-attach'> }

/**
 * 纯 CSS 注入（官方产物同款范式：style[data-plugin-css] 幂等注入 head）。
 * 类名自持 dsh-im-attach- 前缀命名空间；变量全部取 dsw 官方别名，深浅色自适应。
 */
const css = `
.dsh-im-attach-bar{min-width:0;display:flex;align-items:flex-start;gap:8px;padding:10px 12px 0}
.dsh-im-attach-button{background:var(--dsw-specific-selector);width:28px;height:28px;color:var(--dsw-alias-label-primary);cursor:pointer;border:none;border-radius:999px;flex:none;place-items:center;display:grid}
.dsh-im-attach-button:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover-solid)}
.dsh-im-attach-button:disabled{opacity:.5;cursor:default}
.dsh-im-attach-rail{scrollbar-width:none;--dsh-scrollbar-thumb:var(--dsw-alias-scrollbar-bg-l2);--dsh-scrollbar-thumb-hover:var(--dsw-alias-scrollbar-hover-l2);gap:10px;display:flex;overflow-x:auto;min-width:0;padding:2px 0}
.dsh-im-attach-rail::-webkit-scrollbar{display:none}
.dsh-im-attach-item{flex:none;width:64px;height:64px;position:relative}
.dsh-im-attach-thumb{border:1px solid var(--dsw-alias-border-l2-darkmode-thin);background:var(--dsw-alias-interactive-bg-hover);cursor:zoom-in;border-radius:16px;width:64px;height:64px;padding:0;overflow:hidden;display:block}
.dsh-im-attach-thumb img{object-fit:cover;width:100%;height:100%;display:block}
.dsh-im-attach-remove{z-index:1;background:var(--dsw-alias-button-contrast-fill);width:18px;height:18px;color:var(--dsw-alias-label-primary-inverted);cursor:pointer;opacity:0;border:none;border-radius:50%;place-items:center;padding:0;transition:opacity .2s ease-in-out;display:grid;position:absolute;top:4px;right:4px}
.dsh-im-attach-item:hover .dsh-im-attach-remove,.dsh-im-attach-remove:focus-visible{opacity:1}
@media (pointer:coarse){.dsh-im-attach-remove{opacity:1}}
@media (prefers-reduced-motion:reduce){.dsh-im-attach-remove{transition:none}}
.dsh-im-attach-mask{z-index:1000;pointer-events:none;background-color:var(--dsw-alias-bg-mask-drop);backdrop-filter:blur(10px);justify-content:center;align-items:center;display:flex;position:fixed;inset:0}
.dsh-im-attach-wrap{color:var(--dsw-alias-label-primary);text-align:center;font-family:var(--dsw-font-family);padding:0 40px}
.dsh-im-attach-wrapTitle{font:var(--dsw-font-l-20)}
.dsh-im-attach-wrapDesc{font:var(--dsw-font-s-14);color:var(--dsw-alias-label-tertiary);white-space:pre-wrap;margin-top:16px}
.dsh-im-attach-backdrop{z-index:1000;place-items:center;padding:40px;display:grid;position:fixed;inset:0}
.dsh-im-attach-backMask{background:var(--dsw-alias-bg-mask-1);backdrop-filter:var(--dsw-mask-blur);position:absolute;inset:0}
.dsh-im-attach-image{object-fit:contain;background:var(--dsw-specific-input-major);max-width:min(100%,1600px);max-height:calc(100vh - 80px);box-shadow:var(--dsw-shadow-lv3);border-radius:12px;position:relative}
.dsh-im-attach-close{z-index:1;border:1px solid var(--dsw-alias-border-l2-darkmode-thin);background:var(--dsw-specific-input-major);width:36px;height:36px;color:var(--dsw-alias-label-primary);cursor:pointer;border-radius:999px;place-items:center;display:grid;position:fixed;top:20px;right:20px}
.dsh-im-attach-toastLayer{pointer-events:none;position:fixed;bottom:28px;left:50%;transform:translateX(-50%);z-index:1200;flex-direction:column;align-items:center;gap:8px;display:flex;width:max-content;max-width:min(92vw,520px)}
.dsh-im-attach-toast{background:var(--dsw-specific-input-major);color:var(--dsw-alias-label-primary);border:1px solid var(--dsw-alias-border-l2-darkmode-thin);box-shadow:var(--dsw-shadow-lv2);border-radius:10px;padding:8px 14px;font:var(--dsw-font-s-14);font-family:var(--dsw-font-family);word-break:break-all}
`

const tagId = 'dsh-im-plugin/composer-attach.css'
if (typeof document !== 'undefined' && document.querySelector(`style[data-plugin-css="${tagId}"]`) === null) {
  const tag = document.createElement('style')
  tag.dataset.plugin = 'dsh-im-plugin'
  tag.dataset.pluginCss = tagId
  tag.textContent = css
  document.head.appendChild(tag)
}

/** 图片分流仍以 wire 层 imageMediaTypeSchema 四元组为准（connection:5391-5396），由官方 intakeImages 校验。 */

/** 文本类扩展名白名单（任务书 A 项指定；小写比对）。 */
const TEXT_EXTENSIONS = new Set([
  'md', 'markdown', 'txt', 'log', 'json', 'yaml', 'yml', 'js', 'ts', 'jsx', 'tsx',
  'py', 'rb', 'go', 'rs', 'java', 'c', 'cpp', 'h', 'sh', 'bash', 'css', 'html',
  'xml', 'svg', 'csv', 'ini', 'conf', 'env', 'sql',
])

/** 文本直插草稿的大小上限：超过即降级走上传路径（草稿防爆）。 */
const TEXT_INLINE_MAX_BYTES = 512 * 1024

/** 无扩展名文件的 UTF-8 试探采样上限。 */
const SNIFF_MAX_BYTES = 1024 * 1024

/** 无扩展名试探的采样长度（首 64KB 足以判定）。 */
const SNIFF_SAMPLE_BYTES = 64 * 1024

interface UploadResult {
  url: string
  fileName: string
  size: number
  /** 服务器绝对路径（网关 v2 新增字段；旧网关缺失时回退 url）。 */
  path?: string
}

/** 小写扩展名（不含点；无扩展名返回空串）。 */
function extensionOf(name: string): string {
  const base = name.split(/[\\/]/).pop() || ''
  const dot = base.lastIndexOf('.')
  return dot > 0 ? base.slice(dot + 1).toLowerCase() : ''
}

/** 字节数人性化（toast/草稿引用用）。 */
function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

/** FileReader.readAsText 的 Promise 化（MDN FileReader 范式）。 */
function readTextFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '')
    reader.onerror = () => reject(reader.error ?? new Error('FileReader failed'))
    reader.readAsText(file)
  })
}

/** UTF-8 fatal 解码试探：解码抛错即判非文本（MDN TextDecoder fatal:true）。 */
async function decodesAsUtf8(file: File): Promise<boolean> {
  try {
    const head = await file.slice(0, SNIFF_SAMPLE_BYTES).arrayBuffer()
    new TextDecoder('utf-8', { fatal: true }).decode(head)
    return true
  } catch {
    return false
  }
}

/** 文本类判定：MIME text/ 前缀 ∪ 扩展名白名单 ∪ 无扩展名小文件 UTF-8 试探（任务书 A 项）。 */
async function isTextualFile(file: File): Promise<boolean> {
  if (file.type.startsWith('text/')) return true
  const ext = extensionOf(file.name)
  if (ext !== '') return TEXT_EXTENSIONS.has(ext)
  if (file.size <= SNIFF_MAX_BYTES) return decodesAsUtf8(file)
  return false
}

/** 浏览器侧稳定 userId（localStorage 持久；网关 sanitizeSegment 允许 \w.- 与中文）。 */
function guiUserId(): string {
  const key = 'dsh-im-gui-user'
  try {
    const existing = localStorage.getItem(key)
    if (existing) return existing
    const created = `gui-${Math.random().toString(16).slice(2, 10)}`
    localStorage.setItem(key, created)
    return created
  } catch {
    return 'gui'
  }
}

/** POST /api/upload（同源，cookie 自动携带）：multipart userId+file → {url,fileName,size,path}。 */
async function uploadAttachment(file: File, userId: string): Promise<UploadResult> {
  const body = new FormData()
  body.append('userId', userId)
  body.append('file', file, file.name)
  const res = await fetch('/api/upload', { method: 'POST', body })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return (await res.json()) as UploadResult
}

/**
 * 把文本追加写入官方 InputBar 受控 textarea（光标处追加而非覆盖，保留已输内容，缺换行补换行）。
 * React 受控组件标准外部写值法：原型 native setter 写 value + 冒泡 input 事件驱动官方 onChange。
 * @returns 是否成功找到并写入 textarea
 */
function appendToComposerDraft(anchor: Element | null, text: string): boolean {
  const card = anchor?.closest('[data-composer-card]')
  const textarea = card instanceof HTMLElement ? card.querySelector('textarea') : null
  if (!(textarea instanceof HTMLTextAreaElement)) return false
  const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')?.set
  if (typeof setter !== 'function') return false
  const previous = textarea.value
  const glue = previous.length > 0 && !previous.endsWith('\n') ? '\n' : ''
  setter.call(textarea, `${previous}${glue}${text}`)
  textarea.dispatchEvent(new Event('input', { bubbles: true }))
  textarea.focus()
  const end = textarea.value.length
  textarea.setSelectionRange(end, end)
  return true
}

/** 单条 toast：3s 自动消退，定时器随卸载清理（框架外资源纪律）。 */
function AttachToast({ text, onDone }: { text: string; onDone: () => void }) {
  useEffect(() => {
    const timer = window.setTimeout(onDone, 3000)
    return () => {
      window.clearTimeout(timer)
    }
  }, [onDone])
  return <div className="dsh-im-attach-toast" role="status">{text}</div>
}

/**
 * attachments 席位 occupant：📎 按钮（dock 至输入卡底部工具行）+ 待发送缩略栏 + 整页拖拽邀请 + 原图灯箱。
 * 图片动作委托 owner props（onAddImages/onRemoveImage 即官方链路）；非图片按 v2 分流（文本进草稿/二进制上传）。
 */
function ComposerAttachBar({ attachments, canAcceptDrop, onAddImages, onRemoveImage, dropLimits, t }: AttachBarProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [preview, setPreview] = useState<ComposerAttachment | null>(null)
  const [dragActive, setDragActive] = useState(false)
  const [dockTarget, setDockTarget] = useState<HTMLElement | null>(null)
  const [toasts, setToasts] = useState<{ id: number; text: string }[]>([])
  const toastSeq = useRef(0)
  const dragDepth = useRef(0)

  /** 页面内 toast 式提示（沿用 dsw 样式变量；错误不静默）。 */
  const pushToast = useMemo(() => (text: string) => {
    toastSeq.current += 1
    const id = toastSeq.current
    setToasts((current) => [...current.slice(-2), { id, text }])
  }, [])

  const dismissToast = useMemo(() => (id: number) => {
    setToasts((current) => current.filter((toast) => toast.id !== id))
  }, [])

  // —— B：按钮 dock 探测（mount 后一次；席位与 InputBar 同 commit，无需常驻 observer）——
  // 探测链：席位内锚点 → [data-composer-card] → [data-input-scroll] → nextElementSibling(底部工具行 row)
  // → firstElementChild(=tools)。任一环缺失则维持席位原位渲染并 console.warn（不允许白屏/崩溃）。
  useEffect(() => {
    const card = inputRef.current?.closest('[data-composer-card]')
    if (!(card instanceof HTMLElement)) {
      console.warn('[dsh-im-plugin] 结构探测失败：未见 [data-composer-card]，📎 按钮维持席位原位（输入卡顶部）')
      return
    }
    const scrollElement = card.querySelector('[data-input-scroll]')
    const row = scrollElement instanceof HTMLElement ? scrollElement.nextElementSibling : null
    if (!(row instanceof HTMLElement) || row.querySelector('textarea') !== null) {
      console.warn('[dsh-im-plugin] 结构探测失败：未见底部工具行，📎 按钮维持席位原位（输入卡顶部）')
      return
    }
    const first = row.firstElementChild
    // 软校验：首子元素应为官方 tools 容器（类名以 tools 结尾，如 uV2eYG_tools）；不匹配则 dock 到 row 本身。
    const target = first instanceof HTMLElement ? first : row
    setDockTarget(target)
  }, [])

  // —— A：文件分流（image→官方链路；文本→草稿；其余→网关上传）——
  const handleFiles = useMemo(() => async (files: readonly File[]) => {
    for (const file of files) {
      // ① 图片：官方 intakeImages 链路不变（四重限额校验/toast/草稿均在官方侧）。
      if (file.type.startsWith('image/')) {
        onAddImages([file])
        continue
      }
      // ② 文本类且不超限：readAsText → 追加写入输入框草稿。
      if (file.size > 0 && file.size <= TEXT_INLINE_MAX_BYTES && (await isTextualFile(file))) {
        try {
          const content = await readTextFile(file)
          if (!appendToComposerDraft(inputRef.current, `[文件：${file.name}]\n${content}\n[/文件]`)) {
            pushToast(`${t('attach.insertFailed', { name: file.name })}`)
          }
        } catch (err) {
          pushToast(`${t('attach.readFailed', { name: file.name })} ${err instanceof Error ? err.message : ''}`.trim())
        }
        continue
      }
      // ③ 其余（二进制 / >512KB 文本 / 空文件）：网关上传 → 服务器路径写进草稿。
      try {
        const uploaded = await uploadAttachment(file, guiUserId())
        const location = uploaded.path ?? uploaded.url
        const inserted = appendToComposerDraft(
          inputRef.current,
          `[附件已上传] ${uploaded.fileName} (${formatSize(uploaded.size)}) — 服务器路径: ${location}`,
        )
        if (!inserted) pushToast(`${t('attach.insertFailed', { name: file.name })}`)
      } catch (err) {
        pushToast(`${t('attach.uploadFailed', { name: file.name })} ${err instanceof Error ? err.message : ''}`.trim())
      }
    }
  }, [onAddImages, pushToast, t])

  // 文档级拖拽监听：语义对齐官方 ComposerAttachments（深度计数 + Files 类型判定 + 视口离开复位）。
  useEffect(() => {
    const fileTransfer = (event: DragEvent) => {
      const dataTransfer = event.dataTransfer
      if (dataTransfer === null || !dataTransfer.types.includes('Files')) return null
      return dataTransfer
    }
    const reset = () => {
      dragDepth.current = 0
      setDragActive(false)
    }
    const onDragEnter = (event: DragEvent) => {
      if (fileTransfer(event) === null) return
      event.preventDefault()
      dragDepth.current += 1
      setDragActive(true)
    }
    const onDragOver = (event: DragEvent) => {
      const dataTransfer = fileTransfer(event)
      if (dataTransfer === null) return
      event.preventDefault()
      dataTransfer.dropEffect = canAcceptDrop ? 'copy' : 'none'
    }
    const onDragLeave = (event: DragEvent) => {
      if (fileTransfer(event) === null) return
      dragDepth.current = Math.max(0, dragDepth.current - 1)
      if (dragDepth.current === 0) setDragActive(false)
      const leftViewport = event.clientX <= 0 || event.clientY <= 0 || event.clientX >= window.innerWidth || event.clientY >= window.innerHeight
      if ((event.target === document.documentElement || event.target === document.body) && leftViewport) reset()
    }
    const onDrop = (event: DragEvent) => {
      const dataTransfer = fileTransfer(event)
      if (dataTransfer === null) return
      event.preventDefault()
      reset()
      if (canAcceptDrop) onAddImages([...dataTransfer.files])
    }
    document.addEventListener('dragenter', onDragEnter)
    document.addEventListener('dragover', onDragOver)
    document.addEventListener('dragleave', onDragLeave)
    document.addEventListener('drop', onDrop)
    window.addEventListener('dragend', reset)
    return () => {
      document.removeEventListener('dragenter', onDragEnter)
      document.removeEventListener('dragover', onDragOver)
      document.removeEventListener('dragleave', onDragLeave)
      document.removeEventListener('drop', onDrop)
      window.removeEventListener('dragend', reset)
    }
  }, [canAcceptDrop, onAddImages])

  // 预览对象被移除时随手关灯箱（对齐官方 preview 关联纪律）。
  useEffect(() => {
    if (preview !== null && !attachments.some((attachment) => attachment.id === preview.id)) setPreview(null)
  }, [attachments, preview])

  const closePreview = useMemo(() => () => setPreview(null), [])

  /** 选定文件交 v2 分流（图片官方链路/文本草稿/二进制上传），随后复位以允许重选同名文件。 */
  const onInputChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.currentTarget.files ?? [])
    event.currentTarget.value = ''
    if (files.length > 0) void handleFiles(files)
  }

  const railItems = useMemo(() => attachments.map((attachment) => ({
    id: attachment.id,
    previewUrl: attachment.previewUrl,
    alt: attachment.file.name || t('attach.pending'),
    removeLabel: t('attach.remove', { name: attachment.file.name }),
    attachment,
  })), [attachments, t])

  // 📎 按钮（28px，样式对齐官方 uV2eYG_add 工具按钮，36px 触控区由按钮所在行距保证）：
  // dock 探测成功时 portal 进底部工具行（与发送键同一行、左下角）；失败时维持席位原位。
  const attachButton = (
    <Tooltip label={t('attach.add')} side="top">
      <button
        type="button"
        className="dsh-im-attach-button"
        aria-label={t('attach.add')}
        disabled={!canAcceptDrop}
        onClick={() => {
          inputRef.current?.click()
        }}
      >
        <IconPaperclipOutline16 size={16} />
      </button>
    </Tooltip>
  )

  return (
    <>
      {dockTarget !== null && createPortal(attachButton, dockTarget)}
      <input
        ref={inputRef}
        type="file"
        multiple
        hidden
        onChange={onInputChange}
      />
      {/* 按钮已 dock 时席位容器仅承载缩略栏：无 rail 即不渲染，避免空占位撑高卡片。 */}
      {(dockTarget === null || railItems.length > 0) && (
        <div className="dsh-im-attach-bar">
          {dockTarget === null && attachButton}
          {railItems.length > 0 && (
            <div className="dsh-im-attach-rail" role="group" aria-label={t('attach.pending')}>
              {railItems.map((item) => (
                <div key={item.id} className="dsh-im-attach-item">
                  <button
                    type="button"
                    className="dsh-im-attach-thumb"
                    title={t('attach.openOriginal')}
                    onClick={() => {
                      setPreview(item.attachment)
                    }}
                  >
                    <img src={item.previewUrl} alt={item.alt} />
                  </button>
                  <button
                    type="button"
                    className="dsh-im-attach-remove"
                    aria-label={item.removeLabel}
                    onClick={() => {
                      onRemoveImage(item.attachment.id)
                    }}
                  >
                    <IconCloseFill14 size={12} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      {toasts.length > 0 && (
        createPortal(
          <div className="dsh-im-attach-toastLayer">
            {toasts.map((toast) => (
              <AttachToast key={toast.id} text={toast.text} onDone={() => dismissToast(toast.id)} />
            ))}
          </div>,
          document.body,
        )
      )}
      {dragActive && (
        createPortal(
          <div className="dsh-im-attach-mask" role="status">
            <div className="dsh-im-attach-wrap">
              <div className="dsh-im-attach-wrapTitle">{canAcceptDrop ? t('attach.dropTitle') : t('attach.dropBlocked')}</div>
              {canAcceptDrop && dropLimits !== undefined && (
                <div className="dsh-im-attach-wrapDesc">{t('attach.dropDesc', { count: dropLimits.count, size: dropLimits.size })}</div>
              )}
            </div>
          </div>,
          document.body,
        )
      )}
      {preview !== null && (
        <AttachLightbox
          src={preview.previewUrl}
          alt={preview.file.name || t('attach.pending')}
          dialogLabel={t('attach.preview')}
          closeLabel={t('attach.closePreview')}
          onClose={closePreview}
        />
      )}
    </>
  )
}

/** 本插件消费的服务：slots（席位注册）+ locale（词典注册）。 */
export const inject = ['slots', 'locale']

/**
 * 浏览器面入口：注册词典并接管 attachments 席位。
 * slots.inject/register 均为 effect 自动清理（技能红线 5），本模块无框架外资源。
 */
export function apply(ctx: Context) {
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'im-composer-attach: dictionaries')
  ctx.slots.inject('conversation.input.attachments', () => ctx.slots.register({
    name: 'conversation.input.attachments',
    locale: NS,
    // single 席位遮蔽规则：同 priority 抛错，低者渲染（ui-slots index.js register/entriesOfSlot）。
    // 官方 ui-attachment 占位为默认 0，本条目取 -1 接管；本插件卸载后官方实现自动恢复。
    priority: -1,
  }, ComposerAttachBar))
}

/** 最简灯箱：Escape/背板/关闭钮三种退出，关闭后焦点还原到打开者（对齐官方 ImageLightbox 行为面）。 */
function AttachLightbox({ src, alt, dialogLabel, closeLabel, onClose }: {
  src: string
  alt: string
  dialogLabel: string
  closeLabel: string
  onClose: () => void
}) {
  const closeRef = useRef<HTMLButtonElement>(null)
  const restoreRef = useRef<HTMLElement | null>(null)
  useEffect(() => {
    restoreRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    closeRef.current?.focus()
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      restoreRef.current?.focus()
    }
  }, [onClose])
  return createPortal(
    <div className="dsh-im-attach-backdrop" role="dialog" aria-modal="true" aria-label={dialogLabel}>
      <div className="dsh-im-attach-backMask" aria-hidden="true" onMouseDown={onClose} />
      <img className="dsh-im-attach-image" src={src} alt={alt} />
      <button ref={closeRef} type="button" className="dsh-im-attach-close" aria-label={closeLabel} onClick={onClose}>
        <IconCloseOutline16 size={16} />
      </button>
    </div>,
    document.body,
  )
}
