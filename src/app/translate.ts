// 中英对照：联网时把英文片段译成中文并缓存到 IndexedDB，之后离线也能读。
// 翻译服务：MyMemory（免 key、支持跨域；匿名有每日额度，设置里填邮箱可提高额度），
// 失败时回退到 Google 翻译的公开端点。片段原文会发送给翻译服务，仅在生成译文时。

import { db, type TranslationRow } from './db'

/** 这段文字值得翻译吗：以拉丁字母为主、不是已经中文的片段 */
export function needsTranslation(text: string): boolean {
  const latin = (text.match(/[A-Za-z]/g) ?? []).length
  const cjk = (text.match(/[㐀-鿿]/g) ?? []).length
  return latin >= 10 && cjk < latin * 0.3
}

/** 缓存键：书 + 原文内容哈希。换阅读密度后片段边界变了会重新译，旧缓存保留 */
export function translationId(bookId: string, text: string): string {
  let h1 = 0x811c9dc5
  let h2 = 0x01000193
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    h1 = Math.imul(h1 ^ c, 0x01000193)
    h2 = Math.imul(h2 + c, 0x85ebca6b)
  }
  return `${bookId}:${(h1 >>> 0).toString(36)}${(h2 >>> 0).toString(36)}:${text.length}`
}

/** 按句切成不超过 max 字符的块（MyMemory 单次上限约 500 字符） */
export function splitForTranslation(text: string, max = 450): string[] {
  const parts: string[] = []
  for (const para of text.split(/\n{2,}/)) {
    const clean = para.replace(/\s*\n\s*/g, ' ').trim()
    if (!clean) continue
    if (clean.length <= max) {
      parts.push(clean)
      continue
    }
    const sentences = clean.match(/[^.!?…]+[.!?…]+["'”’)]*\s*|[^.!?…]+$/g) ?? [clean]
    let cur = ''
    for (const s of sentences) {
      if (s.length > max) {
        if (cur) parts.push(cur.trim())
        for (let i = 0; i < s.length; i += max) parts.push(s.slice(i, i + max).trim())
        cur = ''
      } else if (cur.length + s.length > max) {
        parts.push(cur.trim())
        cur = s
      } else {
        cur += s
      }
    }
    if (cur.trim()) parts.push(cur.trim())
  }
  return parts.filter(Boolean)
}

async function viaMyMemory(chunk: string, email: string): Promise<string> {
  const url = new URL('https://api.mymemory.translated.net/get')
  url.searchParams.set('q', chunk)
  url.searchParams.set('langpair', 'en|zh-CN')
  if (email.trim()) url.searchParams.set('de', email.trim())
  const res = await fetch(url)
  const data = (await res.json().catch(() => null)) as {
    responseStatus?: number | string
    responseData?: { translatedText?: string }
  } | null
  const out = data?.responseData?.translatedText?.trim()
  if (!res.ok || !out || /MYMEMORY WARNING/i.test(out)) throw new Error('mymemory unavailable')
  return out
}

async function viaGoogle(chunk: string): Promise<string> {
  const url = new URL('https://translate.googleapis.com/translate_a/single')
  url.searchParams.set('client', 'gtx')
  url.searchParams.set('sl', 'en')
  url.searchParams.set('tl', 'zh-CN')
  url.searchParams.set('dt', 't')
  url.searchParams.set('q', chunk)
  const res = await fetch(url)
  if (!res.ok) throw new Error('google unavailable')
  const data = (await res.json()) as [ [string, string][] ]
  const out = (data[0] ?? []).map((seg) => seg[0]).join('').trim()
  if (!out) throw new Error('google empty')
  return out
}

export async function translateChunk(chunk: string, email = ''): Promise<string> {
  try {
    return await viaMyMemory(chunk, email)
  } catch {
    return viaGoogle(chunk)
  }
}

// 同时最多跑 2 个翻译请求，避免刷太快被限流；同一片段的并发请求合并
let active = 0
const queue: (() => void)[] = []
const inflight = new Map<string, Promise<string>>()

function throttled<T>(fn: () => Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const run = () => {
      active++
      fn().then(resolve, reject).finally(() => {
        active--
        queue.shift()?.()
      })
    }
    if (active < 2) run()
    else queue.push(run)
  })
}

/** 取译文：先查本地缓存，没有就联网生成并存回 IndexedDB */
export function getTranslation(bookId: string, text: string, email = ''): Promise<string> {
  const id = translationId(bookId, text)
  const existing = inflight.get(id)
  if (existing) return existing
  const job = throttled(async () => {
    const cached = await db.translations.get(id)
    if (cached) return cached.text
    const chunks = splitForTranslation(text)
    const out: string[] = []
    for (const chunk of chunks) out.push(await translateChunk(chunk, email))
    const row: TranslationRow = { id, bookId, source: text, text: out.join('\n\n'), createdAt: Date.now() }
    await db.translations.put(row)
    return row.text
  })
  inflight.set(id, job)
  job.catch(() => {}).finally(() => inflight.delete(id))
  return job
}
