// Input: 用户在 cordis.yml 中传入的配置
// Output: 校验并填充默认值后的 Config（供 apply 使用）
// Pos: 插件配置 schema，加载时被 Cordis 校验；凡可调参数必须在此定义
import Schema from '@deepseek-ai/schemastery';
// Web 通道默认值（通道可选：只有配置了才启用，故不在 channels 级默认值中强制出现）
const WEB_DEFAULTS = {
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
};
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
}).default({ ...WEB_DEFAULTS });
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
            logLevel: Schema.union(['debug', 'info', 'warn', 'error', 'silent']).default('info'),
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
});
//# sourceMappingURL=config.js.map