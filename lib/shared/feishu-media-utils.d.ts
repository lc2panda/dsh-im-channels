/**
 * 飞书媒体处理工具
 */
import type { Client } from '@larksuiteoapi/node-sdk';
/** 飞书媒体上传结果 */
export interface FeishuMediaUploadResult {
    fileKey: string;
    filename: string;
    size: number;
    mimeType: string;
}
/** 上传飞书媒体文件 */
export declare function uploadFeishuMedia(client: Client, filePath: string, fileType?: 'stream' | 'opus' | 'mp4' | 'pdf' | 'doc' | 'xls' | 'ppt'): Promise<FeishuMediaUploadResult>;
/** 下载飞书媒体文件 */
export declare function downloadFeishuMedia(client: Client, fileKey: string, outputPath: string): Promise<void>;
//# sourceMappingURL=feishu-media-utils.d.ts.map