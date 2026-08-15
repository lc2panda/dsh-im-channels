/**
 * 共享工具函数
 */

import { readFileSync, writeFileSync, mkdirSync, renameSync, existsSync } from 'fs'
import { homedir } from 'os'
import { join } from 'path'
import type { AccessControl, Credentials } from '../types/index.js'

/** 加载 JSON 文件 */
export function loadJson<T>(path: string, defaultValue: T): T {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as T
  } catch {
    return defaultValue
  }
}

/** 原子写入 JSON 文件 */
export function saveJson(path: string, data: unknown, mode = 0o600): void {
  mkdirSync(join(path, '..'), { recursive: true, mode: 0o700 })
  const tmp = `${path}.tmp`
  writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', { mode })
  renameSync(tmp, path)
}

/** 加载凭据 */
export function loadCredentials<T extends Credentials>(
  credentialsPath: string
): T | null {
  return existsSync(credentialsPath)
    ? loadJson<T>(credentialsPath, null as any)
    : null
}

/** 保存凭据 */
export function saveCredentials(credentialsPath: string, creds: Credentials): void {
  saveJson(credentialsPath, creds)
}

/** 加载访问控制配置 */
export function loadAccessControl(accessPath: string): AccessControl {
  return loadJson<AccessControl>(accessPath, {
    dmPolicy: 'pairing',
    allowFrom: [],
    pending: {},
  })
}

/** 保存访问控制配置 */
export function saveAccessControl(accessPath: string, access: AccessControl): void {
  saveJson(accessPath, access)
}

/** 生成 6 位配对码 */
export function generatePairingCode(): string {
  return Math.floor(100000 + Math.random() * 900000).toString()
}

/** 检查配对码是否过期 */
export function isPairingExpired(expiresAt: number): boolean {
  return Date.now() > expiresAt
}

/** 清理过期的配对请求 */
export function cleanupExpiredPairings(access: AccessControl): void {
  const now = Date.now()
  for (const [code, entry] of Object.entries(access.pending)) {
    if (entry.expiresAt < now) {
      delete access.pending[code]
    }
  }
}

/** 分块长文本 */
export function chunkText(text: string, maxLength: number): string[] {
  if (text.length <= maxLength) return [text]
  
  const chunks: string[] = []
  let start = 0
  
  while (start < text.length) {
    chunks.push(text.slice(start, start + maxLength))
    start += maxLength
  }
  
  return chunks
}

/** Markdown 转纯文本 (简化版) */
export function markdownToPlaintext(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, '[代码块]')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/^#+\s+/gm, '')
    .replace(/^[-*]\s+/gm, '• ')
    .trim()
}

/** 获取 DSH Home 路径 */
export function getDshHome(): string {
  return process.env.DSH_HOME || join(homedir(), '.dsh')
}

/** 构造相对于 DSH Home 的路径 */
export function dshHomePath(...segments: string[]): string {
  return join(getDshHome(), ...segments)
}
