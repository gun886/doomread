// 生词本：阅读时点词存生词，本机保存 + 用同步口令加密上传到 KVdb 中转，
// 手机上的背单词空间用同一口令拉取合并。口令只存本机，内容 AES-GCM 加密，
// key 名由口令哈希派生。离线先存本机，联网（保存时/打开时）自动补传续期。

import { lowPerfDevice } from './perf'
import { translateChunk } from './translate'

export interface VocabEntry {
  word: string
  meaning?: string
  phonetic?: string
  sentence: string
  bookTitle: string
  savedAt: number
  device: string
}

export interface SyncState {
  lastOk?: number
  lastError?: string
  lastAttempt?: number
}

const BUCKET = 'C6PGXzjj2YZoSi8wteqA8q'
const KVDB = `https://kvdb.io/${BUCKET}`
const VOCAB_KEY = 'doomread:vocab'
const DEVICE_KEY = 'doomread:deviceId'
const PASS_KEY = 'doomread:syncPassphrase'
const SYNC_KEY = 'doomread:vocabSync'
const DICT_KEY = 'doomread:dictCache'
/** 单个 KVdb 值上限 16KB，base64 分片控制在 12KB 以内 */
export const CHUNK_SIZE = 12000

export function deviceId(): string {
  let id = localStorage.getItem(DEVICE_KEY)
  if (!id) {
    id = (lowPerfDevice() ? 'boox-' : 'phone-') + Math.random().toString(36).slice(2, 10)
    localStorage.setItem(DEVICE_KEY, id)
  }
  return id
}

export function deviceLabel(): string {
  return lowPerfDevice() ? '文石' : '手机'
}

export function loadVocab(): VocabEntry[] {
  try {
    const raw = JSON.parse(localStorage.getItem(VOCAB_KEY) ?? '[]')
    return Array.isArray(raw) ? raw.filter((e) => e && typeof e.word === 'string') : []
  } catch {
    return []
  }
}

function saveVocab(list: VocabEntry[]) {
  localStorage.setItem(VOCAB_KEY, JSON.stringify(list))
}

/** 存一个生词（同词同句去重）；返回是否新增 */
export function addVocab(entry: Omit<VocabEntry, 'savedAt' | 'device'>): boolean {
  const list = loadVocab()
  const key = entry.word.toLowerCase() + '|' + entry.sentence
  if (list.some((e) => e.word.toLowerCase() + '|' + e.sentence === key)) return false
  list.push({ ...entry, savedAt: Date.now(), device: deviceLabel() })
  saveVocab(list)
  return true
}

export function getPassphrase(): string {
  return localStorage.getItem(PASS_KEY) ?? ''
}

export function setPassphrase(p: string) {
  if (p) localStorage.setItem(PASS_KEY, p)
  else localStorage.removeItem(PASS_KEY)
}

export function loadSyncState(): SyncState {
  try {
    return JSON.parse(localStorage.getItem(SYNC_KEY) ?? '{}')
  } catch {
    return {}
  }
}

function saveSyncState(s: SyncState) {
  localStorage.setItem(SYNC_KEY, JSON.stringify(s))
  window.dispatchEvent(new Event('doomread:vocab-sync'))
}

// ---------- 点词提取 ----------

/** 从块文本的点击偏移处提取英文单词；点到的不是英文词返回 undefined */
export function extractWord(text: string, offset: number): { word: string; start: number; end: number } | undefined {
  const isLetter = (c: string | undefined) => !!c && /[A-Za-z]/.test(c)
  let i = Math.min(offset, text.length - 1)
  if (!isLetter(text[i]) && isLetter(text[i - 1])) i--
  if (!isLetter(text[i])) return undefined
  let start = i
  while (start > 0 && /[A-Za-z'’-]/.test(text[start - 1])) start--
  let end = i + 1
  while (end < text.length && /[A-Za-z'’-]/.test(text[end])) end++
  const word = text.slice(start, end).replace(/^[-'’]+|[-'’]+$/g, '')
  if (word.length < 2) return undefined
  return { word, start, end }
}

/** 单词所在的句子（出处例句），过长时截断到单词附近 */
export function sentenceAround(text: string, start: number, end: number): string {
  let a = start
  while (a > 0 && !/[.!?…\n]/.test(text[a - 1])) a--
  let b = end
  while (b < text.length && !/[.!?…\n]/.test(text[b])) b++
  if (b < text.length) b++
  let s = text.slice(a, b).replace(/\s+/g, ' ').trim()
  if (s.length > 300) {
    const at = s.toLowerCase().indexOf(text.slice(start, end).toLowerCase())
    const from = Math.max(0, at - 120)
    s = (from > 0 ? '…' : '') + s.slice(from, from + 300) + '…'
  }
  return s
}

// ---------- 查词 ----------

export interface DictResult {
  meaning?: string
  phonetic?: string
  audio?: string
}

function dictCache(): Record<string, DictResult> {
  try {
    return JSON.parse(localStorage.getItem(DICT_KEY) ?? '{}')
  } catch {
    return {}
  }
}

/** 查词义/音标：dictionaryapi.dev（音标+英文释义+发音音频）+ 现有翻译服务译中文。
 *  失败返回空对象，不抛错、不卡阅读；成功结果缓存本机。 */
export async function lookupWord(word: string, translateEmail = ''): Promise<DictResult> {
  const key = word.toLowerCase()
  const cached = dictCache()[key]
  if (cached?.meaning) return cached
  const out: DictResult = { ...cached }
  try {
    const res = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(key)}`)
    if (res.ok) {
      const data = (await res.json()) as {
        phonetic?: string
        phonetics?: { text?: string; audio?: string }[]
        meanings?: { partOfSpeech?: string; definitions?: { definition?: string }[] }[]
      }[]
      const first = data[0]
      if (first) {
        out.phonetic = first.phonetic || first.phonetics?.find((p) => p.text)?.text
        out.audio = first.phonetics?.find((p) => p.audio)?.audio || undefined
        const defs = (first.meanings ?? [])
          .slice(0, 2)
          .map((m) => `${m.partOfSpeech ?? ''} ${m.definitions?.[0]?.definition ?? ''}`.trim())
          .filter(Boolean)
        if (defs.length) {
          try {
            out.meaning = await translateChunk(defs.join('; '), translateEmail)
          } catch {
            out.meaning = defs.join('; ')
          }
        }
      }
    }
  } catch {
    // 离线或词典不可用：退回只译单词本身
  }
  if (!out.meaning) {
    try {
      const zh = await translateChunk(word, translateEmail)
      if (zh && zh.toLowerCase() !== key) out.meaning = zh
    } catch {
      // 保持空，存词时先存出处，联网后补
    }
  }
  if (out.meaning || out.phonetic) {
    const cache = dictCache()
    cache[key] = out
    try {
      localStorage.setItem(DICT_KEY, JSON.stringify(cache))
    } catch {
      // 缓存满了不影响使用
    }
  }
  return out
}

/** 给已存但缺词义的生词补查（联网时调用，失败静默保留） */
export async function fillMissingMeanings(translateEmail = ''): Promise<void> {
  const list = loadVocab()
  let changed = false
  for (const e of list) {
    if (e.meaning) continue
    const d = await lookupWord(e.word, translateEmail)
    if (d.meaning) {
      e.meaning = d.meaning
      e.phonetic = e.phonetic || d.phonetic
      changed = true
    }
  }
  if (changed) saveVocab(list)
}

// ---------- 加密同步（协议与背单词空间一致，勿单方面改） ----------

const enc = new TextEncoder()
const dec = new TextDecoder()

function toB64(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

function fromB64(b64: string): Uint8Array {
  const s = atob(b64)
  const out = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i)
  return out
}

export async function keyPrefix(passphrase: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', enc.encode(passphrase + ':doomread-vocab-keyname'))
  const hex = [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('')
  return `v1:${hex.slice(0, 32)}:`
}

async function deriveKey(passphrase: string): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey('raw', enc.encode(passphrase), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: enc.encode('doomread-vocab-v1'), iterations: 100000, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}

/** 加密生词列表为 base64 分片（iv 前置） */
export async function encryptVocab(passphrase: string, list: VocabEntry[]): Promise<string[]> {
  const key = await deriveKey(passphrase)
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(list))))
  const all = new Uint8Array(iv.length + cipher.length)
  all.set(iv)
  all.set(cipher, iv.length)
  const b64 = toB64(all)
  const chunks: string[] = []
  for (let i = 0; i < b64.length; i += CHUNK_SIZE) chunks.push(b64.slice(i, i + CHUNK_SIZE))
  return chunks.length ? chunks : ['']
}

/** 解密分片（空间端同协议；此处供测试与将来本机合并用） */
export async function decryptVocab(passphrase: string, chunks: string[]): Promise<VocabEntry[]> {
  const all = fromB64(chunks.join(''))
  const key = await deriveKey(passphrase)
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(all.subarray(0, 12)) }, key, new Uint8Array(all.subarray(12)))
  return JSON.parse(dec.decode(plain)) as VocabEntry[]
}

async function kvSet(key: string, value: string): Promise<void> {
  const res = await fetch(`${KVDB}/${encodeURIComponent(key)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain' },
    body: value,
  })
  if (!res.ok) {
    const body = await res.text().catch(() => '')
    throw new Error(body.includes('not verified') ? '邮箱未验证' : `同步服务返回 ${res.status}`)
  }
}

let syncing: Promise<boolean> | null = null

/** 上传本机全部生词（加密分片 + meta 最后写）。无口令/无生词时跳过。
 *  返回是否成功；状态写入 localStorage 供设置面板显示，失败不静默。 */
export function syncVocab(): Promise<boolean> {
  if (syncing) return syncing
  syncing = (async () => {
    const passphrase = getPassphrase()
    const list = loadVocab()
    if (!passphrase || list.length === 0) return false
    const state = loadSyncState()
    state.lastAttempt = Date.now()
    try {
      const prefix = await keyPrefix(passphrase)
      const chunks = await encryptVocab(passphrase, list)
      const id = deviceId()
      for (let i = 0; i < chunks.length; i++) await kvSet(`${prefix}${id}:${i}`, chunks[i])
      await kvSet(`${prefix}${id}:meta`, JSON.stringify({ chunks: chunks.length, updatedAt: Date.now(), count: list.length }))
      state.lastOk = Date.now()
      state.lastError = undefined
      saveSyncState(state)
      return true
    } catch (e) {
      state.lastError = e instanceof Error ? e.message : '同步失败'
      saveSyncState(state)
      return false
    } finally {
      syncing = null
    }
  })()
  return syncing
}

/** 打开应用时：补词义 + 重传续期（失败只记状态，不打扰阅读） */
export function vocabOnOpen(translateEmail = '') {
  if (!getPassphrase() || loadVocab().length === 0) return
  void fillMissingMeanings(translateEmail).then(() => syncVocab())
}
