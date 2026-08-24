// Input: 微信 iLink 协议（@wechatbot/wechatbot SDK）+ 微信通道配置
// Output: 实现 ImChannel 的微信通道（完整 SDK 能力：文本/图片/语音/文件/视频/URL/引用/打字状态）
// Pos: 第一个 IM 通道实现；与腾讯 iLink Bot API 的唯一对接点
import { WeChatBot } from '@wechatbot/wechatbot';
/** 创建微信通道（单用户：二维码渲染到终端，配对码走 SDK 默认 stdin 提示） */
export function createWechatChannel(config) {
    const bot = new WeChatBot({
        storage: 'file',
        storageDir: config.storageDir,
        logLevel: config.logLevel ?? 'info',
        botAgent: config.botAgent,
        loginCallbacks: {
            onQrUrl: (url) => void renderQr(url),
            onScanned: () => console.log('[im/wechat] 已扫码，请在手机上确认登录'),
            onExpired: () => console.log('[im/wechat] 二维码已过期，重新生成中…'),
            // onVerifyCode 不提供：SDK 默认走 stdin 提示输入配对码
        },
    });
    bot.on('login', () => console.log('[im/wechat] 登录成功，开始接收消息'));
    bot.on('session:expired', () => console.warn('[im/wechat] 会话过期（ret:-14），SDK 将自动重新登录'));
    bot.on('session:restored', () => console.log('[im/wechat] 会话已恢复'));
    bot.on('error', (err) => console.error('[im/wechat] 运行错误：', err));
    return {
        name: 'wechat',
        async start() {
            await bot.login();
            await bot.start();
        },
        stop() {
            bot.stop();
        },
        onMessage(handler) {
            bot.onMessage(async (raw) => {
                const msg = await adaptMessage(raw, bot, config.downloadMedia !== false);
                handler(msg);
            });
        },
        async send(userId, content) {
            await bot.send(userId, adaptSend(content));
        },
        async sendTyping(userId) {
            await bot.sendTyping(userId);
        },
        async stopTyping(userId) {
            await bot.stopTyping(userId);
        },
    };
}
/** 微信消息 → 通道无关消息（含媒体下载、引用提取、占位文本） */
async function adaptMessage(msg, bot, downloadMedia) {
    const attachments = [];
    const metadata = [];
    // 提取引用消息
    const quote = adaptQuote(msg.quotedMessage);
    // SDK 的 bot.download(msg) 每调用一次只取「优先级最高的首个媒体」（image>file>video>voice）；
    // 多图片/多文件时循环会重复下载同一首个。为此：超过 1 件时仅下载首个，余以描述标注。
    const totalMedia = msg.images.length + msg.files.length + msg.voices.length + msg.videos.length;
    if (downloadMedia && totalMedia > 1) {
        metadata.push(`（共 ${totalMedia} 个媒体，已选取首个下载）`);
    }
    // 文本（纯文本消息直接用）
    if (msg.type === 'text') {
        const text = quote ? prefixQuote(msg.text, quote) : msg.text;
        return { userId: msg.userId, text, quote, kind: 'text' };
    }
    // 媒体消息：下载（可选）+ 占位/转写
    if (downloadMedia) {
        // 图片
        for (let i = 0; i < msg.images.length; i++) {
            const img = msg.images[i];
            try {
                const media = await bot.download(msg); // SDK 优先级 image>file>video>voice
                if (media?.data) {
                    attachments.push({
                        type: 'image',
                        data: media.data,
                        fileName: media.fileName ?? `image-${Date.now()}-${i}.png`,
                        url: img.url,
                    });
                }
            }
            catch (err) {
                metadata.push(`（图片 ${i + 1} 下载失败）`);
                console.warn(`[im/wechat] 图片下载失败：`, err.message);
            }
        }
        // 文件
        for (let i = 0; i < msg.files.length; i++) {
            const file = msg.files[i];
            try {
                const media = await bot.download(msg).catch(() => null);
                if (media?.data) {
                    attachments.push({
                        type: 'file',
                        data: media.data,
                        fileName: file.fileName ?? media.fileName ?? `file-${Date.now()}-${i}.bin`,
                        size: file.size,
                    });
                    metadata.push(`[文件：${file.fileName ?? '未命名'}，${file.size ? `${(file.size / 1024).toFixed(1)}KB` : '未知大小'}]`);
                }
            }
            catch {
                metadata.push(`[文件 ${file.fileName ?? `${i + 1}`} 下载失败]`);
            }
        }
        // 语音
        for (let i = 0; i < msg.voices.length; i++) {
            const voice = msg.voices[i];
            // 若有转写文本，直接用（模型可读）；否则下载语音字节备用
            if (voice.text) {
                metadata.push(`[语音转文字：${voice.text}${voice.durationMs ? `，时长 ${voice.durationMs}ms` : ''}]`);
            }
            else {
                try {
                    const media = await bot.download(msg).catch(() => null);
                    if (media?.data) {
                        attachments.push({
                            type: 'voice',
                            data: media.data,
                            fileName: media.fileName ?? `voice-${Date.now()}-${i}.${media.format ?? 'silk'}`,
                            format: media.format,
                            durationMs: voice.durationMs,
                        });
                        metadata.push(`[语音${voice.durationMs ? `：${voice.durationMs}ms` : ''}，已保存为 ${media.format ?? 'silk'}]`);
                    }
                }
                catch {
                    metadata.push(`[语音 ${i + 1} 下载失败]`);
                }
            }
        }
        // 视频
        for (let i = 0; i < msg.videos.length; i++) {
            try {
                const media = await bot.download(msg).catch(() => null);
                if (media?.data) {
                    attachments.push({
                        type: 'video',
                        data: media.data,
                        fileName: media.fileName ?? `video-${Date.now()}-${i}.mp4`,
                    });
                    metadata.push(`[视频${msg.videos[i].durationMs ? `：${msg.videos[i].durationMs}ms` : ''}]`);
                }
            }
            catch {
                metadata.push(`[视频 ${i + 1} 下载失败]`);
            }
        }
    }
    // 组装最终文本：文本占位转描述（模型可读的 media 描述在 metadata 里）
    let text = msg.text;
    if (metadata.length) {
        text = (text && !/^\[(image|file|video|voice)\]$/.test(text) ? `${text}\n` : '') + metadata.join('\n');
    }
    if (quote)
        text = prefixQuote(text, quote);
    // 前面已 early-return 'text'，此处 msg.type 已收窄为非 text”；直接断言
    const kind = msg.type;
    return { userId: msg.userId, text: text || '[媒体消息]', attachments: attachments.length ? attachments : undefined, quote, kind };
}
/** 引用消息 → ImQuote */
function adaptQuote(q) {
    if (!q)
        return undefined;
    return { title: q.title, text: q.text, type: q.type };
}
/** 在文本前缀注入引用上下文 */
function prefixQuote(text, quote) {
    const qText = quote.text ?? quote.title ?? '';
    if (!qText)
        return text;
    return `[引用 ${quote.title ?? '上一条'}：${qText.slice(0, 300)}]\n${text}`;
}
/** 通道无关内容 → 微信 SendContent（自动路由：file 按扩展名转图片/视频/普通文件） */
function adaptSend(content) {
    if (typeof content === 'string')
        return { text: stripIfLong(content) };
    if ('text' in content && content.text !== undefined)
        return { text: stripIfLong(content.text) };
    if ('image' in content && content.image)
        return { image: content.image, caption: content.caption };
    if ('video' in content && content.video)
        return { video: content.video, caption: content.caption };
    if ('url' in content && content.url)
        return { url: content.url, fileName: content.fileName, caption: content.caption };
    if ('file' in content && content.file) {
        return { file: content.file, fileName: content.fileName, caption: content.caption };
    }
    // 兜底：按对象 {text} 或空
    return { text: content.text ?? '' };
}
/** 微信单条文本软上限保守截断（太长走 bridge 切分） */
function stripIfLong(text) {
    return text;
}
/** 在终端渲染二维码（qrcode-terminal 为 CJS，动态导入） */
async function renderQr(url) {
    console.log('\n[im/wechat] 请用微信扫码登录：\n');
    try {
        const { generate } = await import('qrcode-terminal');
        generate(url, { small: true }, (q) => process.stdout.write(q + '\n'));
    }
    catch {
        console.log(url);
    }
    console.log('\n[im/wechat] 若二维码未显示，将上方链接转为二维码后扫码\n');
}
//# sourceMappingURL=wechat.js.map