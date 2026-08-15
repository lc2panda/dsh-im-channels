/**
 * 飞书媒体处理工具
 */

import type { Client } from '@larksuiteoapi/node-sdk'
import { readFileSync, createReadStream } from 'fs'
import { basename } from 'path'

/** 飞书媒体上传结果 */
export interface FeishuMediaUploadResult {
  fileKey: string
  filename: string
  size: number
  mimeType: string
}

/** 上传飞书媒体文件 */
export async function uploadFeishuMedia(
  client: Client,
  filePath: string,
  fileType: 'stream' | 'opus' | 'mp4' | 'pdf' | 'doc' | 'xls' | 'ppt' = 'stream'
): Promise<FeishuMediaUploadResult> {
  const filename = basename(filePath)
  const fileBuffer = readFileSync(filePath)
  
  // 使用飞书 SDK 上传文件
  const result = await client.im.file.create({
    data: {
      file_type: fileType,
      file_name: filename,
      file: createReadStream(filePath),
    },
  }) as any
  
  if (!result || !result.data?.file_key) {
    throw new Error('飞书文件上传失败')
  }
  
  return {
    fileKey: result.data.file_key,
    filename,
    size: fileBuffer.length,
    mimeType: detectMimeType(filename),
  }
}

/** 下载飞书媒体文件 */
export async function downloadFeishuMedia(
  client: Client,
  fileKey: string,
  outputPath: string
): Promise<void> {
  const result = await client.im.file.get({
    path: {
      file_key: fileKey,
    },
  })
  
  if (!result) {
    throw new Error('飞书文件下载失败')
  }
  
  // SDK 提供 writeFile 方法直接写入
  await result.writeFile(outputPath)
}

/** 检测 MIME 类型 */
function detectMimeType(filename: string): string {
  const ext = filename.split('.').pop()?.toLowerCase()
  
  const extMap: Record<string, string> = {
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
  }
  
  return extMap[ext || ''] || 'application/octet-stream'
}
