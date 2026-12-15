// 解析在 Web Worker 中运行，不阻塞界面。见 spec“输入格式与解析”。

import type { ParsedBook } from '../core/types'
import { parseEpub } from '../parsers/epub'
import { parseMarkdown } from '../parsers/markdown'

export interface ParseRequest {
  id: number
  name: string
  data: ArrayBuffer
}

export type ParseResponse = { id: number; ok: true; result: ParsedBook } | { id: number; ok: false; error: string }

async function sha256(data: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', data)
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

self.onmessage = async (e: MessageEvent<ParseRequest>) => {
  const { id, name, data } = e.data
  try {
    const bookId = await sha256(data)
    let result: ParsedBook
    if (/\.epub$/i.test(name)) {
      result = await parseEpub(data, bookId)
    } else if (/\.(md|markdown|txt)$/i.test(name)) {
      result = { book: parseMarkdown(new TextDecoder().decode(data), bookId, name), resources: {} }
    } else {
      throw new Error('不支持的文件格式，请选择 EPUB 或 Markdown 文件')
    }
    const transfer = Object.values(result.resources).map((r) => r.data.buffer as ArrayBuffer)
    self.postMessage({ id, ok: true, result } satisfies ParseResponse, { transfer })
  } catch (err) {
    self.postMessage({ id, ok: false, error: err instanceof Error ? err.message : String(err) } satisfies ParseResponse)
  }
}
