/**
 * 微信媒体处理工具
 */
/** AES-128-ECB 加密 */
export declare function encryptAesEcb(plain: Buffer, key: Buffer): Buffer;
/** AES-128-ECB 解密 */
export declare function decryptAesEcb(encrypted: Buffer, key: Buffer): Buffer;
/** 解析 AES Key（支持双编码：base64 或 base64(hex)） */
export declare function parseAesKey(rawKey: string): Buffer;
/** 生成 16 字节随机 AES key */
export declare function generateAesKey(): Buffer;
/** 检测文件 MIME 类型 */
export declare function detectMimeType(filename: string, buffer?: Buffer): string;
/** 微信媒体上传结果 */
export interface WechatMediaUploadResult {
    itemType: number;
    url: string;
    fullUrl: string;
    aesKey: string;
    md5: string;
    size: number;
    filename?: string;
}
/** 上传微信媒体文件 */
export declare function uploadWechatMedia(apiFetch: (endpoint: string, body: any) => Promise<any>, filePath: string, itemType?: 2 | 3): Promise<WechatMediaUploadResult>;
/** 下载微信媒体文件 */
export declare function downloadWechatMedia(url: string, aesKey: string, outputPath: string): Promise<void>;
//# sourceMappingURL=media-utils.d.ts.map