/**
 * 微信媒体处理工具
 */

import { createCipheriv, createDecipheriv, randomBytes } from 'crypto'
import { readFileSync, writeFileSync } from 'fs'
import { basename } from 'path'

/** AES-128-ECB 加密 */
export function encryptAesEcb(plain: Buffer, key: Buffer): Buffer {
  const cipher = createCipheriv('aes-128-ecb', key, null)
  cipher.setAutoPadding(true)
  return Buffer.concat([cipher.update(plain), cipher.final()])
}

/** AES-128-ECB 解密 */
export function decryptAesEcb(encrypted: Buffer, key: Buffer): Buffer {
  const decipher = createDecipheriv('aes-128-ecb', key, null)
  decipher.setAutoPadding(true)
  return Buffer.concat([decipher.update(encrypted), decipher.final()])
}

/** 解析 AES Key（支持双编码：base64 或 base64(hex)） */
export function parseAesKey(rawKey: string): Buffer {
  const decoded = Buffer.from(rawKey, 'base64')
  
  // 如果解码后长度是 16，直接使用
  if (decoded.length === 16) return decoded
  
  // 否则尝试作为 hex 字符串解析
  const hexStr = decoded.toString('utf-8')
  if (hexStr.length === 32 && /^[0-9a-fA-F]+$/.test(hexStr)) {
    return Buffer.from(hexStr, 'hex')
  }
  
  // 降级：截取前 16 字节
  return decoded.subarray(0, 16)
}

/** 生成 16 字节随机 AES key */
export function generateAesKey(): Buffer {
  return randomBytes(16)
}

/** 检测文件 MIME 类型 */
export function detectMimeType(filename: string, buffer?: Buffer): string {
  const ext = filename.split('.').pop()?.toLowerCase()
  
  // 基于扩展名
  const extMap: Record<string, string> = {
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    gif: 'image/gif',
    webp: 'image/webp',
    mp3: 'audio/mpeg',
    wav: 'audio/wav',
    mp4: 'video/mp4',
    pdf: 'application/pdf',
    txt: 'text/plain',
    json: 'application/json',
  }
  
  if (ext && extMap[ext]) return extMap[ext]
  
  // 基于魔术字节
  if (buffer && buffer.length >= 4) {
    const magic = buffer.subarray(0, 4).toString('hex')
    if (magic.startsWith('ffd8ff')) return 'image/jpeg'
    if (magic.startsWith('89504e47')) return 'image/png'
    if (magic.startsWith('47494638')) return 'image/gif'
    if (magic.startsWith('52494646')) return 'image/webp'
  }
  
  return 'application/octet-stream'
}

/** 微信媒体上传结果 */
export interface WechatMediaUploadResult {
  itemType: number  // 2=image, 3=file
  url: string
  fullUrl: string
  aesKey: string  // base64 编码
  md5: string
  size: number
  filename?: string
}

/** 上传微信媒体文件 */
export async function uploadWechatMedia(
  apiFetch: (endpoint: string, body: any) => Promise<any>,
  filePath: string,
  itemType: 2 | 3 = 3  // 2=image, 3=file
): Promise<WechatMediaUploadResult> {
  // 1. 读取文件
  const fileBuffer = readFileSync(filePath)
  const filename = basename(filePath)
  const mimeType = detectMimeType(filename, fileBuffer)
  
  // 2. 生成 AES key 并加密
  const aesKey = generateAesKey()
  const encryptedBuffer = encryptAesEcb(fileBuffer, aesKey)
  
  // 3. 计算 MD5
  const crypto = await import('crypto')
  const md5 = crypto.createHash('md5').update(encryptedBuffer).digest('hex')
  
  // 4. 获取上传 URL
  const uploadInfo = await apiFetch('ilink/bot/getuploadurl', {
    type: itemType,
    size: encryptedBuffer.length,
    md5,
  })
  
  if (!uploadInfo.url) {
    throw new Error('获取上传 URL 失败')
  }
  
  // 5. 上传到 CDN
  const uploadRes = await fetch(uploadInfo.url, {
    method: 'PUT',
    headers: {
      'Content-Type': mimeType,
      'Content-Length': String(encryptedBuffer.length),
    },
    body: encryptedBuffer,
  })
  
  if (!uploadRes.ok) {
    throw new Error(`CDN 上传失败: ${uploadRes.status}`)
  }
  
  // 6. 返回结果
  return {
    itemType,
    url: uploadInfo.url.split('?')[0] || uploadInfo.url, // 移除签名参数
    fullUrl: uploadInfo.full_url || uploadInfo.url,
    aesKey: aesKey.toString('base64'),
    md5,
    size: fileBuffer.length,
    filename,
  }
}

/** 下载微信媒体文件 */
export async function downloadWechatMedia(
  url: string,
  aesKey: string,
  outputPath: string
): Promise<void> {
  // 1. 下载加密文件
  const res = await fetch(url)
  if (!res.ok) {
    throw new Error(`下载失败: ${res.status}`)
  }
  
  const encryptedBuffer = Buffer.from(await res.arrayBuffer())
  
  // 2. 解析 AES key 并解密
  const key = parseAesKey(aesKey)
  const decryptedBuffer = decryptAesEcb(encryptedBuffer, key)
  
  // 3. 保存文件
  writeFileSync(outputPath, decryptedBuffer)
}
