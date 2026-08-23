// Input:  ctx（browser cordis 上下文，需 slots + locale 服务）；
//         conversation.input.attachments 席位 owner props（attachments/canAcceptDrop/onAddImages/onRemoveImage/dropLimits）
// Output: 向该席位注册 📎 附件入口组件（隐藏 file input → 官方 onAddImages 链路），并注册本模块双语词典
// Pos:    官方 GUI 输入栏 attachments 席位的接管点（priority -1 遮蔽官方 occupant；卸载即回归官方）。
//         一旦我被修改，请更新我的头部注释，以及所属文件夹的 README.md。
//
// 设计事实（全部锚定本机安装树源码，考证见 .audit/research-v2/ETA_INPUT_CAPABILITY.md §5.2）：
// - 席位契约：runner 内嵌清单 dsh-cordis-client-runner/lib/client.js（key conversation.input.attachments，
//   kind single, scope session-maybe）；owner props 原文见
//   dsh-client-ui-conversation/lib/types/client/contract/slots.d.ts:22 ComposerAttachmentsOwnerProps。
// - single 席位选举：dsh-client-ui-slots/lib/index.js register()——同 key 同 priority 抛错；entriesOfSlot()
//   取 priority 升序第一个 live entry（最低者渲染）。官方 ui-attachment 注册未带 priority（=0），
//   故本模块取 -1 接管；本插件卸载后官方 ComposerAttachments 自动恢复渲染。
//   类型注释同义：ui-slots lib/types/index.d.ts:380「lowest renders; same key + same priority throws」。
// - onAddImages 即 InputBar.intakeImages（conversation/lib/client.js:3841）：四重限额校验（类型/张数/
//   单文件/总量）+ 拒绝理由 toast，随后走 composer.bar inject 的 addImages→createDraftImages 官方草稿链。
//   本组件不做任何自造校验、不创建 objectURL（预览用官方草稿自带 previewUrl，无 revoke 义务）。
// - accept 白名单 = wire 层 imageMediaTypeSchema 四元组（connection/lib/client.js:5391-5396），
//   属协议常量而非部署可调参数，故按规范红线 4 的反面（协议事实）硬编码。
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
  'attach.add': '添加图片',
  'attach.dropTitle': '释放以添加图片',
  'attach.dropDesc': '单条消息最多 {count} 张，单张不超过 {size}',
  'attach.dropBlocked': '当前无法添加图片',
  'attach.pending': '待发送图片',
  'attach.openOriginal': '查看原图',
  'attach.remove': '移除 {name}',
  'attach.preview': '图片预览',
  'attach.closePreview': '关闭预览',
} as const

/** 英文词典（与中文逐键对齐，满足双语平衡约束）。 */
export const en: Record<keyof typeof zh, string> = {
  'attach.add': 'Add images',
  'attach.dropTitle': 'Drop to add images',
  'attach.dropDesc': 'Up to {count} images per message, {size} each',
  'attach.dropBlocked': "Images can't be added right now",
  'attach.pending': 'Pending images',
  'attach.openOriginal': 'Open original',
  'attach.remove': 'Remove {name}',
  'attach.preview': 'Image preview',
  'attach.closePreview': 'Close preview',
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
`

const tagId = 'dsh-im-plugin/composer-attach.css'
if (typeof document !== 'undefined' && document.querySelector(`style[data-plugin-css="${tagId}"]`) === null) {
  const tag = document.createElement('style')
  tag.dataset.plugin = 'dsh-im-plugin'
  tag.dataset.pluginCss = tagId
  tag.textContent = css
  document.head.appendChild(tag)
}

/** 文件选择器 accept 白名单 = prompt wire 层 imageMediaTypeSchema 四元组（connection:5391-5396）。 */
const ACCEPT = 'image/png,image/jpeg,image/webp,image/gif'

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

/**
 * attachments 席位 occupant：顶部 📎 按钮 + 待发送缩略栏 + 整页拖拽邀请 + 原图灯箱。
 * 数据动作全部委托 owner props（onAddImages/onRemoveImage 即官方链路），本组件零自造校验。
 */
function ComposerAttachBar({ attachments, canAcceptDrop, onAddImages, onRemoveImage, dropLimits, t }: AttachBarProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [preview, setPreview] = useState<ComposerAttachment | null>(null)
  const [dragActive, setDragActive] = useState(false)
  const dragDepth = useRef(0)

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

  /** 选定文件全量交给官方 intakeImages（限额校验/toast/草稿均在官方侧），随后复位以允许重选同名文件。 */
  const onInputChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.currentTarget.files ?? [])
    if (files.length > 0) onAddImages(files)
    event.currentTarget.value = ''
  }

  const railItems = useMemo(() => attachments.map((attachment) => ({
    id: attachment.id,
    previewUrl: attachment.previewUrl,
    alt: attachment.file.name || t('attach.pending'),
    removeLabel: t('attach.remove', { name: attachment.file.name }),
    attachment,
  })), [attachments, t])

  return (
    <>
      <div className="dsh-im-attach-bar">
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
            <IconPaperclipOutline16 size={14} />
          </button>
        </Tooltip>
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPT}
          multiple
          hidden
          onChange={onInputChange}
        />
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
