// 中英对照：联网时把英文片段译成中文并缓存到 IndexedDB，之后离线也能读。
//
// 翻译引擎顺序（前一个失败自动切下一个，失败的引擎冷却几分钟不再重试，
// 免得在连不上的设备上每段都干等超时）：
//   1. DeepSeek（可选）：设置里填了自己的 API key 才启用，key 只存本机
//      localStorage，只发给 api.deepseek.com；没填或失败自动往下走。
//   2. 火山翻译网页接口（免 key，国内直连，支持跨域）。
//   3. Google 翻译公开端点（免 key；无 VPN 的文石上通常连不上，冷却后跳过）。
//   4. MyMemory（免 key 但匿名每日额度低，设置里填邮箱可提高额度）垫底。
// 片段原文会发送给翻译服务，仅在生成译文时。
//
// 腾讯 TranSmart 已于 2026-11 停服、微软 Edge 免费 token 接口已返回 404，
// 两者都实测不可用，不再接入。

import { db, type TranslationRow } from './db'

export interface TranslateOptions {
  /** MyMemory 额度邮箱（可选） */
  email?: string
  /** DeepSeek API key（可选，只存本机）；填了优先走 AI 翻译 */
  deepseekKey?: string
}

function normalizeOpts(opts: string | TranslateOptions = ''): TranslateOptions {
  return typeof opts === 'string' ? { email: opts } : opts
}

/** 这段文字值得翻译吗：以拉丁字母为主、不是已经中文的片段 */
export function needsTranslation(text: string): boolean {
  const latin = (text.match(/[A-Za-z]/g) ?? []).length
  const cjk = (text.match(/[㐀-鿿]/g) ?? []).length
  return latin >= 10 && cjk < latin * 0.3
}

/** 译文缓存版本：换引擎/提质量时 +1，旧缓存自动失效重译（书、进度、生词不受影响） */
export const TRANSLATION_CACHE_VERSION = 2

/** 缓存键：版本 + 书 + 原文内容哈希。换阅读密度后片段边界变了会重新译，旧缓存保留 */
export function translationId(bookId: string, text: string): string {
  let h1 = 0x811c9dc5
  let h2 = 0x01000193
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    h1 = Math.imul(h1 ^ c, 0x01000193)
    h2 = Math.imul(h2 + c, 0x85ebca6b)
  }
  return `v${TRANSLATION_CACHE_VERSION}:${bookId}:${(h1 >>> 0).toString(36)}${(h2 >>> 0).toString(36)}:${text.length}`
}

/** 按句切成不超过 max 字符的块，段落之间保持分开（拼回时恢复段落） */
export function splitForTranslation(text: string, max = 1200): string[] {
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

// ---------- 引擎失败冷却 ----------
// 某个引擎在这台设备上连不上/被限流时，冷却期内直接跳过，不让每段译文都等它超时。

type EngineName = 'deepseek' | 'volcano' | 'google' | 'mymemory'
const cooldownUntil = new Map<EngineName, number>()

function inCooldown(name: EngineName): boolean {
  return (cooldownUntil.get(name) ?? 0) > Date.now()
}

function coolDown(name: EngineName, ms: number): void {
  cooldownUntil.set(name, Date.now() + ms)
}

/** 仅供测试重置冷却状态 */
export function resetEngineCooldowns(): void {
  cooldownUntil.clear()
}

class EngineError extends Error {
  status?: number
  constructor(message: string, status?: number) {
    super(message)
    this.status = status
  }
}

/** 带超时的 fetch；旧浏览器没有 AbortController 时退化为竞速超时（请求本身不取消） */
async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : undefined
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : undefined
  try {
    const req = fetch(url, controller ? { ...init, signal: controller.signal } : init)
    if (controller) return await req
    return await Promise.race([
      req,
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), timeoutMs)),
    ])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

// ---------- 各引擎 ----------

/** DeepSeek 对话通道（翻译、语境解析、长难句分析共用同一套超时/冷却）。
 *  respectCooldown=true 时冷却期内直接抛错、不发请求（解析类功能用，
 *  免得 key 无效时每次点击都干等）；翻译走 translateChunk 的引擎兜底，
 *  由那边统一管理冷却，传 false。失败时按翻译同样的规则写入冷却：
 *  key 无效/余额不足（401/402）冷却 10 分钟，其他失败 1 分钟。 */
export async function deepseekChat(
  system: string,
  user: string,
  apiKey: string,
  respectCooldown = true,
): Promise<string> {
  if (respectCooldown && inCooldown('deepseek')) throw new EngineError('deepseek cooling down')
  try {
    const res = await fetchWithTimeout(
      'https://api.deepseek.com/chat/completions',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({
          model: 'deepseek-chat',
          temperature: 0.3,
          stream: false,
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: user },
          ],
        }),
      },
      60_000,
    )
    if (!res.ok) throw new EngineError('deepseek unavailable', res.status)
    const data = (await res.json().catch(() => null)) as {
      choices?: { message?: { content?: string } }[]
    } | null
    const out = data?.choices?.[0]?.message?.content?.trim()
    if (!out) throw new EngineError('deepseek empty')
    return out
  } catch (e) {
    const status = e instanceof EngineError ? e.status : undefined
    coolDown('deepseek', status === 401 || status === 402 ? 10 * 60_000 : 60_000)
    throw e
  }
}

async function viaDeepSeek(chunk: string, apiKey: string): Promise<string> {
  return deepseekChat(
    '你是一位专业的文学翻译，把用户给的英文译成简体中文。译文要自然流畅、符合中文阅读习惯，人名地名译法前后一致；保留原文的段落划分（段与段之间空一行）。只输出译文本身，不要解释、不要加引号或标题。',
    chunk,
    apiKey,
    false,
  )
}

async function viaVolcano(chunk: string): Promise<string> {
  const res = await fetchWithTimeout(
    'https://translate.volcengine.com/crx/translate/v1/',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ source_language: 'en', target_language: 'zh', text: chunk }),
    },
    12_000,
  )
  if (!res.ok) throw new EngineError('volcano unavailable', res.status)
  const data = (await res.json().catch(() => null)) as { translation?: string } | null
  const out = data?.translation?.trim()
  if (!out) throw new EngineError('volcano empty')
  return out
}

async function viaGoogle(chunk: string): Promise<string> {
  const url = new URL('https://translate.googleapis.com/translate_a/single')
  url.searchParams.set('client', 'gtx')
  url.searchParams.set('sl', 'en')
  url.searchParams.set('tl', 'zh-CN')
  url.searchParams.set('dt', 't')
  url.searchParams.set('q', chunk)
  const res = await fetchWithTimeout(url.toString(), {}, 8_000)
  if (!res.ok) throw new EngineError('google unavailable', res.status)
  const data = (await res.json()) as [[string, string][]]
  const out = (data[0] ?? []).map((seg) => seg[0]).join('').trim()
  if (!out) throw new EngineError('google empty')
  return out
}

async function viaMyMemoryOnce(chunk: string, email: string): Promise<string> {
  const url = new URL('https://api.mymemory.translated.net/get')
  url.searchParams.set('q', chunk)
  url.searchParams.set('langpair', 'en|zh-CN')
  if (email.trim()) url.searchParams.set('de', email.trim())
  const res = await fetchWithTimeout(url.toString(), {}, 8_000)
  const data = (await res.json().catch(() => null)) as {
    responseStatus?: number | string
    responseData?: { translatedText?: string }
  } | null
  const out = data?.responseData?.translatedText?.trim()
  if (!res.ok || !out || /MYMEMORY WARNING/i.test(out)) throw new EngineError('mymemory unavailable', res.status)
  return out
}

async function viaMyMemory(chunk: string, email: string): Promise<string> {
  // MyMemory 单次上限约 500 字符，长块先切小再逐块译
  if (chunk.length <= 450) return viaMyMemoryOnce(chunk, email)
  const out: string[] = []
  for (const part of splitForTranslation(chunk, 450)) out.push(await viaMyMemoryOnce(part, email))
  return out.join(' ')
}

/** 译一块：DeepSeek（有 key 时）→ 火山 → Google → MyMemory，逐个兜底 */
export async function translateChunk(chunk: string, opts: string | TranslateOptions = ''): Promise<string> {
  const { email = '', deepseekKey = '' } = normalizeOpts(opts)
  const key = deepseekKey.trim()
  const engines: { name: EngineName; run: () => Promise<string>; cooldownMs: number }[] = [
    ...(key
      ? [{ name: 'deepseek' as const, run: () => viaDeepSeek(chunk, key), cooldownMs: 60_000 }]
      : []),
    { name: 'volcano', run: () => viaVolcano(chunk), cooldownMs: 5 * 60_000 },
    { name: 'google', run: () => viaGoogle(chunk), cooldownMs: 5 * 60_000 },
    { name: 'mymemory', run: () => viaMyMemory(chunk, email), cooldownMs: 5 * 60_000 },
  ]
  let lastError: unknown
  for (const engine of engines) {
    if (inCooldown(engine.name)) continue
    try {
      return await engine.run()
    } catch (e) {
      lastError = e
      // key 无效/余额不足这类错误短时间不会自愈，冷却久一点，免得每段都先等它失败
      const status = e instanceof EngineError ? e.status : undefined
      const ms = engine.name === 'deepseek' && (status === 401 || status === 402) ? 10 * 60_000 : engine.cooldownMs
      coolDown(engine.name, ms)
    }
  }
  throw lastError ?? new Error('no translation engine available')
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
export function getTranslation(bookId: string, text: string, opts: string | TranslateOptions = ''): Promise<string> {
  const options = normalizeOpts(opts)
  const id = translationId(bookId, text)
  const existing = inflight.get(id)
  if (existing) return existing
  const job = throttled(async () => {
    const cached = await db.translations.get(id)
    if (cached) return cached.text
    // DeepSeek 上下文大，整段一起译质量更好；免费引擎块小一点更稳
    const chunks = splitForTranslation(text, options.deepseekKey?.trim() ? 3000 : 1200)
    const out: string[] = []
    for (const chunk of chunks) out.push(await translateChunk(chunk, options))
    const row: TranslationRow = { id, bookId, source: text, text: out.join('\n\n'), createdAt: Date.now() }
    await db.translations.put(row)
    return row.text
  })
  inflight.set(id, job)
  job.catch(() => {}).finally(() => inflight.delete(id))
  return job
}
