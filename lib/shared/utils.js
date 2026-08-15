/**
 * 共享工具函数
 */
import { readFileSync, writeFileSync, mkdirSync, renameSync, existsSync } from 'fs';
import { homedir } from 'os';
import { join } from 'path';
/** 加载 JSON 文件 */
export function loadJson(path, defaultValue) {
    try {
        return JSON.parse(readFileSync(path, 'utf8'));
    }
    catch {
        return defaultValue;
    }
}
/** 原子写入 JSON 文件 */
export function saveJson(path, data, mode = 0o600) {
    mkdirSync(join(path, '..'), { recursive: true, mode: 0o700 });
    const tmp = `${path}.tmp`;
    writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', { mode });
    renameSync(tmp, path);
}
/** 加载凭据 */
export function loadCredentials(credentialsPath) {
    return existsSync(credentialsPath)
        ? loadJson(credentialsPath, null)
        : null;
}
/** 保存凭据 */
export function saveCredentials(credentialsPath, creds) {
    saveJson(credentialsPath, creds);
}
/** 加载访问控制配置 */
export function loadAccessControl(accessPath) {
    return loadJson(accessPath, {
        dmPolicy: 'pairing',
        allowFrom: [],
        pending: {},
    });
}
/** 保存访问控制配置 */
export function saveAccessControl(accessPath, access) {
    saveJson(accessPath, access);
}
/** 生成 6 位配对码 */
export function generatePairingCode() {
    return Math.floor(100000 + Math.random() * 900000).toString();
}
/** 检查配对码是否过期 */
export function isPairingExpired(expiresAt) {
    return Date.now() > expiresAt;
}
/** 清理过期的配对请求 */
export function cleanupExpiredPairings(access) {
    const now = Date.now();
    for (const [code, entry] of Object.entries(access.pending)) {
        if (entry.expiresAt < now) {
            delete access.pending[code];
        }
    }
}
/** 分块长文本 */
export function chunkText(text, maxLength) {
    if (text.length <= maxLength)
        return [text];
    const chunks = [];
    let start = 0;
    while (start < text.length) {
        chunks.push(text.slice(start, start + maxLength));
        start += maxLength;
    }
    return chunks;
}
/** Markdown 转纯文本 (简化版) */
export function markdownToPlaintext(markdown) {
    return markdown
        .replace(/```[\s\S]*?```/g, '[代码块]')
        .replace(/`([^`]+)`/g, '$1')
        .replace(/\*\*([^*]+)\*\*/g, '$1')
        .replace(/\*([^*]+)\*/g, '$1')
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
        .replace(/^#+\s+/gm, '')
        .replace(/^[-*]\s+/gm, '• ')
        .trim();
}
/** 获取 DSH Home 路径 */
export function getDshHome() {
    return process.env.DSH_HOME || join(homedir(), '.dsh');
}
/** 构造相对于 DSH Home 的路径 */
export function dshHomePath(...segments) {
    return join(getDshHome(), ...segments);
}
//# sourceMappingURL=utils.js.map