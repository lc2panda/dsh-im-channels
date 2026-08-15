/**
 * 共享工具函数
 */
import type { AccessControl, Credentials } from '../types/index.js';
/** 加载 JSON 文件 */
export declare function loadJson<T>(path: string, defaultValue: T): T;
/** 原子写入 JSON 文件 */
export declare function saveJson(path: string, data: unknown, mode?: number): void;
/** 加载凭据 */
export declare function loadCredentials<T extends Credentials>(credentialsPath: string): T | null;
/** 保存凭据 */
export declare function saveCredentials(credentialsPath: string, creds: Credentials): void;
/** 加载访问控制配置 */
export declare function loadAccessControl(accessPath: string): AccessControl;
/** 保存访问控制配置 */
export declare function saveAccessControl(accessPath: string, access: AccessControl): void;
/** 生成 6 位配对码 */
export declare function generatePairingCode(): string;
/** 检查配对码是否过期 */
export declare function isPairingExpired(expiresAt: number): boolean;
/** 清理过期的配对请求 */
export declare function cleanupExpiredPairings(access: AccessControl): void;
/** 分块长文本 */
export declare function chunkText(text: string, maxLength: number): string[];
/** Markdown 转纯文本 (简化版) */
export declare function markdownToPlaintext(markdown: string): string;
/** 获取 DSH Home 路径 */
export declare function getDshHome(): string;
/** 构造相对于 DSH Home 的路径 */
export declare function dshHomePath(...segments: string[]): string;
//# sourceMappingURL=utils.d.ts.map