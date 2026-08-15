/**
 * 微信频道实现
 */
import { randomBytes } from 'crypto';
import { readFileSync, writeFileSync, mkdirSync, existsSync, renameSync } from 'fs';
import { join } from 'path';
import { loadCredentials, loadAccessControl, saveAccessControl, generatePairingCode, cleanupExpiredPairings, chunkText, markdownToPlaintext, } from '../shared/utils.js';
import { uploadWechatMedia, downloadWechatMedia, } from '../shared/media-utils.js';
export class WechatChannel {
    ctx;
    config;
    onMessage;
    type = 'wechat';
    stopped = false;
    creds;
    access;
    contextTokenMap = new Map();
    pendingAttachments = new Map();
    syncBuf = '';
    CREDENTIALS_FILE;
    ACCESS_FILE;
    CONTEXT_TOKENS_FILE;
    SYNC_BUF_FILE;
    INBOX_DIR;
    constructor(ctx, config, onMessage) {
        this.ctx = ctx;
        this.config = config;
        this.onMessage = onMessage;
        const { stateDir } = config;
        mkdirSync(stateDir, { recursive: true, mode: 0o700 });
        this.CREDENTIALS_FILE = join(stateDir, 'credentials.json');
        this.ACCESS_FILE = join(stateDir, 'access.json');
        this.CONTEXT_TOKENS_FILE = join(stateDir, 'context-tokens.json');
        this.SYNC_BUF_FILE = join(stateDir, 'sync_buf.txt');
        this.INBOX_DIR = join(stateDir, 'inbox');
        mkdirSync(this.INBOX_DIR, { recursive: true, mode: 0o700 });
        this.creds = loadCredentials(this.CREDENTIALS_FILE);
        this.access = loadAccessControl(this.ACCESS_FILE);
        // 加载 context_token
        if (existsSync(this.CONTEXT_TOKENS_FILE)) {
            const data = JSON.parse(readFileSync(this.CONTEXT_TOKENS_FILE, 'utf8'));
            this.contextTokenMap = new Map(Object.entries(data));
        }
        // 加载 sync_buf
        if (existsSync(this.SYNC_BUF_FILE)) {
            this.syncBuf = readFileSync(this.SYNC_BUF_FILE, 'utf8').trim();
        }
    }
    async start() {
        if (!this.creds?.token || !this.creds?.baseUrl) {
            this.ctx.logger('wechat').warn('凭据未配置，跳过启动');
            return;
        }
        this.stopped = false;
        this.startPolling();
    }
    async stop() {
        this.stopped = true;
        this.persistContextTokens();
    }
    async sendMessage(userId, text, extra) {
        if (!this.creds)
            throw new Error('凭据未配置');
        const plaintext = markdownToPlaintext(text);
        const chunks = chunkText(plaintext, this.config.textChunkLimit ?? 2000);
        const contextToken = this.contextTokenMap.get(userId) || '';
        // 发送文本消息
        for (const chunk of chunks) {
            await this.apiFetch('ilink/bot/sendmessage', {
                msg: {
                    to_user_id: userId,
                    message_type: 2,
                    message_state: 2,
                    context_token: contextToken,
                    item_list: [{ type: 1, text_item: { text: chunk } }],
                },
            });
        }
        // 处理文件上传
        if (extra?.files && extra.files.length > 0) {
            for (const filePath of extra.files) {
                try {
                    const result = await uploadWechatMedia((endpoint, body) => this.apiFetch(endpoint, body), filePath, 3 // type=3 表示文件
                    );
                    await this.apiFetch('ilink/bot/sendmessage', {
                        msg: {
                            to_user_id: userId,
                            message_type: 2,
                            message_state: 2,
                            context_token: contextToken,
                            item_list: [
                                {
                                    type: result.itemType,
                                    url: result.url,
                                    full_url: result.fullUrl,
                                    aeskey: result.aesKey,
                                    md5: result.md5,
                                    size: result.size,
                                    filename: result.filename,
                                },
                            ],
                        },
                    });
                    this.ctx.logger('wechat').info(`文件已上传: ${result.filename}`);
                }
                catch (error) {
                    this.ctx.logger('wechat').error(`文件上传失败: ${error.message}`);
                }
            }
        }
    }
    async downloadAttachment(attachmentId) {
        const info = this.pendingAttachments.get(attachmentId);
        if (!info)
            throw new Error(`附件不存在: ${attachmentId}`);
        const outputPath = join(this.INBOX_DIR, `${attachmentId}.tmp`);
        await downloadWechatMedia(info.url || info.full_url, info.encryptKey || info.aeskey, outputPath);
        const buffer = readFileSync(outputPath);
        return buffer;
    }
    // ========== 私有方法 ==========
    async startPolling() {
        this.ctx.logger('wechat').info('启动 iLink 长轮询');
        while (!this.stopped) {
            try {
                const data = await this.apiFetch('ilink/bot/getupdates', {
                    get_updates_buf: this.syncBuf,
                    longpolling_timeout: 35000,
                }, 40000);
                if (data.get_updates_buf) {
                    this.syncBuf = data.get_updates_buf;
                    writeFileSync(this.SYNC_BUF_FILE, this.syncBuf, 'utf8');
                }
                const msgs = data.msgs || [];
                for (const msg of msgs) {
                    await this.processMessage(msg);
                }
            }
            catch (error) {
                if (this.stopped)
                    break;
                this.ctx.logger('wechat').error(`轮询错误: ${error.message}`);
                await new Promise((r) => setTimeout(r, 5000));
            }
        }
        this.ctx.logger('wechat').info('iLink 长轮询已停止');
    }
    async processMessage(msg) {
        const userId = msg.from_user_id;
        if (!userId || userId.endsWith('@im.bot'))
            return;
        // 访问控制
        if (!this.isUserAllowed(userId)) {
            await this.handlePairing(userId, msg);
            return;
        }
        // 提取文本
        const text = this.extractText(msg);
        // 更新 context_token
        if (msg.context_token) {
            this.contextTokenMap.set(userId, msg.context_token);
            this.debouncedPersist();
        }
        // 通知上层
        await this.onMessage({
            userId,
            text,
            timestamp: Date.now(),
            messageId: msg.msg_id,
            contentType: 'text',
            contextToken: msg.context_token,
        });
    }
    extractText(msg) {
        if (msg.text_item?.text)
            return msg.text_item.text;
        if (msg.item_list) {
            const textItems = msg.item_list.filter((i) => i.type === 1);
            if (textItems.length > 0)
                return textItems[0].text_item?.text || textItems[0].text || '';
        }
        return '[非文本消息]';
    }
    isUserAllowed(userId) {
        if (this.access.dmPolicy === 'disabled')
            return false;
        if (this.access.dmPolicy === 'allowlist') {
            return this.access.allowFrom.includes(userId);
        }
        return true; // pairing 模式
    }
    async handlePairing(userId, _msg) {
        cleanupExpiredPairings(this.access);
        const existing = Object.entries(this.access.pending).find(([_, e]) => e.senderId === userId);
        if (existing) {
            const [code, entry] = existing;
            entry.replies++;
            if (entry.replies >= 2) {
                await this.sendMessage(userId, `你的配对码是 ${code}，请让管理员执行配对命令。`);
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
            await this.sendMessage(userId, `你的配对码是 ${code}，有效期 10 分钟。`);
        }
    }
    async apiFetch(endpoint, body, timeoutMs = 15000) {
        if (!this.creds)
            throw new Error('凭据未配置');
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), timeoutMs);
        try {
            const baseUrl = this.creds.baseUrl.endsWith('/')
                ? this.creds.baseUrl
                : `${this.creds.baseUrl}/`;
            const res = await fetch(`${baseUrl}${endpoint}`, {
                method: 'POST',
                headers: this.buildHeaders(),
                body: JSON.stringify({
                    ...body,
                    base_info: { channel_version: '2.4.6' },
                    bot_agent: 'dsh-im-channels/0.1.0',
                }),
                signal: controller.signal,
            });
            if (!res.ok)
                throw new Error(`HTTP ${res.status}`);
            const data = await res.json();
            if (data.ret !== 0 && data.ret !== undefined) {
                const errmsg = data.errmsg || data.error_message || `ret=${data.ret}`;
                throw new Error(`iLink API ${endpoint}: ${errmsg}`);
            }
            return data;
        }
        finally {
            clearTimeout(timeout);
        }
    }
    buildHeaders() {
        if (!this.creds)
            throw new Error('凭据未配置');
        return {
            'Content-Type': 'application/json',
            'AuthorizationType': 'ilink_bot_token',
            'Authorization': `Bearer ${this.creds.token}`,
            'X-WECHAT-UIN': this.randomWechatUin(),
            'iLink-App-Id': 'bot',
            'iLink-App-ClientVersion': String(this.encodeClientVersion('2.4.6')),
        };
    }
    randomWechatUin() {
        const uint32 = randomBytes(4).readUInt32BE(0);
        return Buffer.from(String(uint32), 'utf-8').toString('base64');
    }
    encodeClientVersion(version) {
        const parts = version.split('.').map((p) => parseInt(p, 10) || 0);
        const major = (parts[0] ?? 0) & 0xff;
        const minor = (parts[1] ?? 0) & 0xff;
        const patch = (parts[2] ?? 0) & 0xff;
        return (major << 16) | (minor << 8) | patch;
    }
    persistTimer = null;
    debouncedPersist() {
        if (this.persistTimer)
            return;
        this.persistTimer = setTimeout(() => {
            this.persistTimer = null;
            this.persistContextTokens();
        }, 5000);
    }
    persistContextTokens() {
        const obj = Object.fromEntries(this.contextTokenMap);
        const tmp = `${this.CONTEXT_TOKENS_FILE}.tmp`;
        writeFileSync(tmp, JSON.stringify(obj, null, 2) + '\n', { mode: 0o600 });
        renameSync(tmp, this.CONTEXT_TOKENS_FILE);
    }
}
//# sourceMappingURL=wechat-channel.js.map