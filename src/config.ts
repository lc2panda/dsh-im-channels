// Input: 用户在 cordis.yml 中传入的配置
// Output: 校验并填充默认值后的 Config（供 apply 使用）
// Pos: 插件配置 schema，加载时被 Cordis 校验；凡可调参数必须在此定义
import Schema from '@deepseek-ai/schemastery'
import type { WechatChannelConfig } from './channels/wechat.js'
import type { WebChannelConfig } from './channels/web.js'

export interface Config {
  /** mobile 默认 workspace（分组）；新用户/未指定时归属此分组 */
  workspace?: {
    /** workspace 目录（绝对路径）。缺省 ~/.dsh/mobile-workspace */
    dir?: string
    /** workspace 显示标题。缺省 'mobile' */
    title?: string
  }
  /** 各 IM 通道配置；配置了哪个通道就启用哪个 */
  channels?: {
    /** 微信 iLink 通道（默认启用，{} 即用默认值） */
    wechat?: WechatChannelConfig
    /** Web 通道（浏览器 WS+HTTP 接入，配置了即启用） */
    web?: WebChannelConfig
    // 未来：dingtalk?: DingTalkChannelConfig
  }
  /** IM 消息驱动的 dsh agent 配置 */
  agent?: {
    /** 预设 id；缺省用 harness 的默认预设（香草少校） */
    preset?: string
    /** 提供方路由（须在调用时已注册对应适配器）；缺省用默认模型选择 */
    provider?: string
    /** 模型 id，由 provider 适配器解释；缺省用默认模型选择 */
    model?: string
    /** 单次对话模型请求的最大输出 token */
    maxTokens?: number
  }
  /** 单条 IM 消息的字符上限，超过则切分多条；缺省 4000 */
  maxReplyLength?: number
  /** 发回前剥离 markdown（微信原生支持 md 渲染，缺省 false = 保留原始 md） */
  stripMarkdown?: boolean
  /** agent 处理期间向对端发送「正在输入」状态；缺省 true */
  typingIndicator?: boolean
  /** 下载入站媒体（图片/文件/语音/视频）并保存进 workspace 供 agent 读取；缺省 true */
  inboundMedia?: boolean
  /** rc.8：入站图片经 attachments 服务成为真 ImageBlock（多模态模型可直接看图）；缺省 true */
  imageAttachments?: boolean
  /**
   * 【接口预留·未实现】语音输入能力（指挥官裁决 2026-08-23：暂缓，仅预留）。
   * 未来形态：客户端 MediaRecorder 录音 → 网关 ASR 代理转写（密钥不下发浏览器）→ 文本回填草稿。
   * 启用前 enabled 恒为 false 且零行为；设计骨架见 .audit/research-v2/ETA_INPUT_CAPABILITY.md §5.3。
   */
  voice?: {
    /** 总开关；false 时任何语音相关路径零行为 */
    enabled?: boolean
    /** 单条录音上限（秒），预留 */
    maxDurationSeconds?: number
    /** 录音 MIME 提示（iOS Safari 需回退 audio/mp4），预留 */
    mimeHint?: string
    /** ASR 转写服务端点（网关代理转发，密钥留在服务端），预留 */
    asrEndpoint?: string
    /** ASR 模型名，预留 */
    asrModel?: string
  }
}

// Web 通道默认值（通道可选：只有配置了才启用，故不在 channels 级默认值中强制出现）
const WEB_DEFAULTS: Required<WebChannelConfig> = {
  port: 3081,
  host: '127.0.0.1',
  token: '',
  maxUploadSize: 50 * 1024 * 1024,
  enableHttps: false,
  certPath: '',
  keyPath: '',
  trustProxy: false,
  corsOrigin: '*',
  attachmentsDir: '.im-attachments',
  guiProxy: '',
}
const webSchema = Schema.object({
  port: Schema.number().default(WEB_DEFAULTS.port),
  host: Schema.string().default(WEB_DEFAULTS.host),
  token: Schema.string().default(WEB_DEFAULTS.token),
  maxUploadSize: Schema.number().default(WEB_DEFAULTS.maxUploadSize),
  enableHttps: Schema.boolean().default(WEB_DEFAULTS.enableHttps),
  certPath: Schema.string().default(WEB_DEFAULTS.certPath),
  keyPath: Schema.string().default(WEB_DEFAULTS.keyPath),
  trustProxy: Schema.boolean().default(WEB_DEFAULTS.trustProxy),
  corsOrigin: Schema.string().default(WEB_DEFAULTS.corsOrigin),
  attachmentsDir: Schema.string().default(WEB_DEFAULTS.attachmentsDir),
  guiProxy: Schema.string().default(WEB_DEFAULTS.guiProxy),
}).default({ ...WEB_DEFAULTS })

// 嵌套对象必须给 `.default()` 传完整默认对象（schemastery `default(value: T)` 要求完整 output 类型），
// 字段内的 default 定义 input 侧可选性。`as Schema<Config>` 调和 input/output 与 Config 类型。
export const Config = Schema.object({
  workspace: Schema.object({
    dir: Schema.string().default('~/.dsh/mobile-workspace'),
    title: Schema.string().default('mobile'),
  }).default({ dir: '~/.dsh/mobile-workspace', title: 'mobile' }),
  channels: Schema.object({
    wechat: Schema.object({
      storageDir: Schema.string().default('~/.wechatbot'),
      logLevel: Schema.union(['debug', 'info', 'warn', 'error', 'silent'] as const).default('info'),
      botAgent: Schema.string().default('dsh-im-plugin/0.1.0'),
      downloadMedia: Schema.boolean().default(true),
    }).default({
      storageDir: '~/.wechatbot',
      logLevel: 'info',
      botAgent: 'dsh-im-plugin/0.1.0',
      downloadMedia: true,
    }),
    web: webSchema,
  }).default({
    wechat: {
      storageDir: '~/.wechatbot',
      logLevel: 'info',
      botAgent: 'dsh-im-plugin/0.1.0',
      downloadMedia: true,
    },
    web: { ...WEB_DEFAULTS },
  }),
  agent: Schema.object({
    preset: Schema.string(),
    provider: Schema.string(),
    model: Schema.string(),
    maxTokens: Schema.number(),
  }).default({ preset: '', provider: '', model: '', maxTokens: 0 }),
  maxReplyLength: Schema.number().default(4000),
  stripMarkdown: Schema.boolean().default(false),
  typingIndicator: Schema.boolean().default(true),
  inboundMedia: Schema.boolean().default(true),
  imageAttachments: Schema.boolean().default(true),
}) as unknown as Schema<Config>
