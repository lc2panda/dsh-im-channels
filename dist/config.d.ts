import Schema from '@deepseek-ai/schemastery';
import type { WechatChannelConfig } from './channels/wechat.js';
import type { WebChannelConfig } from './channels/web.js';
export interface Config {
    /** mobile 默认 workspace（分组）；新用户/未指定时归属此分组 */
    workspace?: {
        /** workspace 目录（绝对路径）。缺省 ~/.dsh/mobile-workspace */
        dir?: string;
        /** workspace 显示标题。缺省 'mobile' */
        title?: string;
    };
    /** 各 IM 通道配置；配置了哪个通道就启用哪个 */
    channels?: {
        /** 微信 iLink 通道（默认启用，{} 即用默认值） */
        wechat?: WechatChannelConfig;
        /** Web 通道（浏览器 WS+HTTP 接入，配置了即启用） */
        web?: WebChannelConfig;
    };
    /** IM 消息驱动的 dsh agent 配置 */
    agent?: {
        /** 预设 id；缺省用 harness 的默认预设（香草少校） */
        preset?: string;
        /** 提供方路由（须在调用时已注册对应适配器）；缺省用默认模型选择 */
        provider?: string;
        /** 模型 id，由 provider 适配器解释；缺省用默认模型选择 */
        model?: string;
        /** 单次对话模型请求的最大输出 token */
        maxTokens?: number;
    };
    /** 单条 IM 消息的字符上限，超过则切分多条；缺省 4000 */
    maxReplyLength?: number;
    /** 发回前剥离 markdown（微信原生支持 md 渲染，缺省 false = 保留原始 md） */
    stripMarkdown?: boolean;
    /** agent 处理期间向对端发送「正在输入」状态；缺省 true */
    typingIndicator?: boolean;
    /** 下载入站媒体（图片/文件/语音/视频）并保存进 workspace 供 agent 读取；缺省 true */
    inboundMedia?: boolean;
    /** rc.8：入站图片经 attachments 服务成为真 ImageBlock（多模态模型可直接看图）；缺省 true */
    imageAttachments?: boolean;
    /**
     * 【接口预留·未实现】语音输入能力（指挥官裁决 2026-08-23：暂缓，仅预留）。
     * 未来形态：客户端 MediaRecorder 录音 → 网关 ASR 代理转写（密钥不下发浏览器）→ 文本回填草稿。
     * 启用前 enabled 恒为 false 且零行为；设计骨架见 .audit/research-v2/ETA_INPUT_CAPABILITY.md §5.3。
     */
    voice?: {
        /** 总开关；false 时任何语音相关路径零行为 */
        enabled?: boolean;
        /** 单条录音上限（秒），预留 */
        maxDurationSeconds?: number;
        /** 录音 MIME 提示（iOS Safari 需回退 audio/mp4），预留 */
        mimeHint?: string;
        /** ASR 转写服务端点（网关代理转发，密钥留在服务端），预留 */
        asrEndpoint?: string;
        /** ASR 模型名，预留 */
        asrModel?: string;
    };
}
export declare const Config: Schema<Config>;
//# sourceMappingURL=config.d.ts.map