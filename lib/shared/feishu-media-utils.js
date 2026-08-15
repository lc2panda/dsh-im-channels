/**
 * 飞书媒体处理工具
 */
import { readFileSync, createReadStream } from 'fs';
import { basename } from 'path';
/** 上传飞书媒体文件 */
export async function uploadFeishuMedia(client, filePath, fileType = 'stream') {
    const filename = basename(filePath);
    const fileBuffer = readFileSync(filePath);
    // 使用飞书 SDK 上传文件
    const result = await client.im.file.create({
        data: {
            file_type: fileType,
            file_name: filename,
            file: createReadStream(filePath),
        },
    });
    if (!result || !result.data?.file_key) {
        throw new Error('飞书文件上传失败');
    }
    return {
        fileKey: result.data.file_key,
        filename,
        size: fileBuffer.length,
        mimeType: detectMimeType(filename),
    };
}
/** 下载飞书媒体文件 */
export async function downloadFeishuMedia(client, fileKey, outputPath) {
    const result = await client.im.file.get({
        path: {
            file_key: fileKey,
        },
    });
    if (!result) {
        throw new Error('飞书文件下载失败');
    }
    // SDK 提供 writeFile 方法直接写入
    await result.writeFile(outputPath);
}
/** 检测 MIME 类型 */
function detectMimeType(filename) {
    const ext = filename.split('.').pop()?.toLowerCase();
    const extMap = {
        jpg: 'image/jpeg',
        jpeg: 'image/jpeg',
        png: 'image/png',
        gif: 'image/gif',
        webp: 'image/webp',
        mp4: 'video/mp4',
        pdf: 'application/pdf',
        doc: 'application/msword',
        docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        xls: 'application/vnd.ms-excel',
        xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    };
    return extMap[ext || ''] || 'application/octet-stream';
}
//# sourceMappingURL=feishu-media-utils.js.map