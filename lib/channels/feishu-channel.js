/**
 * 飞书频道实现
 */
import * as lark from '@larksuiteoapi/node-sdk';
import { mkdirSync } from 'fs';
import { join } from 'path';
import { loadCredentials, loadAccessControl, saveAccessControl, generatePairingCode, cleanupExpiredPairings, chunkText, markdownToPlaintext, } from '../shared/utils.js';
import { uploadFeishuMedia, downloadFeishuMedia, } from '../shared/feishu-media-utils.js';
export class FeishuChannel {
    ctx;
    config;
    onMessage;
    type = 'feishu';
    client = null;
    wsClient = null;
    creds;
    access;
    CREDENTIALS_FILE;
    ACCESS_FILE;
    INBOX_DIR;
    constructor(ctx, config, onMessage) {
        this.ctx = ctx;
        this.config = config;
        this.onMessage = onMessage;
        const { stateDir } = config;
        mkdirSync(stateDir, { recursive: true, mode: 0o700 });
        this.CREDENTIALS_FILE = join(stateDir, 'credentials.json');
        this.ACCESS_FILE = join(stateDir, 'access.json');
        this.INBOX_DIR = join(stateDir, 'inbox');
        mkdirSync(this.INBOX_DIR, { recursive: true, mode: 0o700 });
        this.creds = loadCredentials(this.CREDENTIALS_FILE);
        this.access = loadAccessControl(this.ACCESS_FILE);
    }
    async start() {
        if (!this.creds?.appId || !this.creds?.appSecret) {
            this.ctx.logger('feishu').warn('凭据未配置，跳过启动');
            return;
        }
        const domain = this.config.domain || this.creds.domain || 'feishu';
        // 创建飞书客户端
        this.client = new lark.Client({
            appId: this.creds.appId,
            appSecret: this.creds.appSecret,
            domain: domain === 'lark' ? lark.Domain.Lark : lark.Domain.Feishu,
            loggerLevel: lark.LoggerLevel.warn,
        });
        // 创建 WebSocket 长连接客户端
        this.wsClient = new lark.WSClient({
            appId: this.creds.appId,
            appSecret: this.creds.appSecret,
            domain: domain === 'lark' ? lark.Domain.Lark : lark.Domain.Feishu,
            loggerLevel: lark.LoggerLevel.warn,
        });
        // 监听消息事件 (使用类型断言绕过类型检查)
        const wsClientAny = this.wsClient;
        if (wsClientAny.on) {
            wsClientAny.on('im.message.receive_v1', async (data) => {
                await this.handleMessage(data);
            });
        }
        // 启动 WebSocket 连接
        this.wsClient.start({
            eventDispatcher: new lark.EventDispatcher({}).register({
                'im.message.receive_v1': async (data) => {
                    await this.handleMessage(data);
                },
            }),
        });
        this.ctx.logger('feishu').info('飞书 WebSocket 长连接已启动');
    }
    async stop() {
        if (this.wsClient) {
            // @ts-ignore - close method might not be in types
            this.wsClient.close?.();
        }
        this.ctx.logger('feishu').info('飞书频道已停止');
    }
    async sendMessage(_userId, text, extra) {
        if (!this.client)
            throw new Error('飞书客户端未初始化');
        if (!extra?.chat_id)
            throw new Error('缺少 chat_id');
        const plaintext = markdownToPlaintext(text);
        const chunks = chunkText(plaintext, this.config.textChunkLimit ?? 2000);
        // 发送文本消息
        for (const chunk of chunks) {
            await this.client.im.message.create({
                data: {
                    receive_id: extra.chat_id,
                    msg_type: 'text',
                    content: JSON.stringify({ text: chunk }),
                },
                params: {
                    receive_id_type: 'chat_id',
                },
            });
        }
        // 处理文件上传
        if (extra?.files && extra.files.length > 0) {
            for (const filePath of extra.files) {
                try {
                    const result = await uploadFeishuMedia(this.client, filePath, 'stream');
                    await this.client.im.message.create({
                        data: {
                            receive_id: extra.chat_id,
                            msg_type: 'file',
                            content: JSON.stringify({ file_key: result.fileKey }),
                        },
                        params: {
                            receive_id_type: 'chat_id',
                        },
                    });
                    this.ctx.logger('feishu').info(`文件已上传: ${result.filename}`);
                }
                catch (error) {
                    this.ctx.logger('feishu').error(`文件上传失败: ${error.message}`);
                }
            }
        }
    }
    async downloadAttachment(attachmentId) {
        if (!this.client)
            throw new Error('飞书客户端未初始化');
        const outputPath = join(this.INBOX_DIR, `${attachmentId}.tmp`);
        await downloadFeishuMedia(this.client, attachmentId, outputPath);
        const fs = await import('fs');
        const buffer = fs.readFileSync(outputPath);
        return buffer;
    }
    // ========== 私有方法 ==========
    async handleMessage(data) {
        try {
            const message = data.message;
            if (!message)
                return;
            const userId = message.sender?.sender_id?.user_id;
            const chatId = message.chat_id;
            if (!userId || !chatId)
                return;
            // 访问控制
            if (!this.isUserAllowed(userId)) {
                await this.handlePairing(userId, chatId);
                return;
            }
            // 提取文本
            const text = this.extractText(message);
            // 通知上层
            await this.onMessage({
                userId,
                text,
                timestamp: Date.now(),
                messageId: message.message_id,
                contentType: 'text',
                chatId,
            });
        }
        catch (error) {
            this.ctx.logger('feishu').error(`消息处理失败: ${error.message}`);
        }
    }
    extractText(message) {
        if (message.message_type === 'text') {
            try {
                const content = JSON.parse(message.content);
                return content.text || '[空消息]';
            }
            catch {
                return message.content || '[解析失败]';
            }
        }
        return '[非文本消息]';
    }
    isUserAllowed(userId) {
        if (this.access.dmPolicy === 'disabled')
            return false;
        if (this.access.dmPolicy === 'allowlist') {
            return this.access.allowFrom.includes(userId);
        }
        return true;
    }
    async handlePairing(userId, chatId) {
        cleanupExpiredPairings(this.access);
        const existing = Object.entries(this.access.pending).find(([_, e]) => e.senderId === userId);
        if (existing) {
            const [code, entry] = existing;
            entry.replies++;
            if (entry.replies >= 2) {
                await this.sendMessage(userId, `你的配对码是 ${code}，请让管理员执行配对命令。`, { chat_id: chatId });
            }
        }
        else {
            const code = generatePairingCode();
            this.access.pending[code] = {
                senderId: userId,
                createdAt: Date.now(),
                expiresAt: Date.now() + 600000,
                replies: 1,
            };
            saveAccessControl(this.ACCESS_FILE, this.access);
            await this.sendMessage(userId, `你的配对码是 ${code}，有效期 10 分钟。`, { chat_id: chatId });
        }
    }
}
//# sourceMappingURL=feishu-channel.js.map