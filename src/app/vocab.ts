// 生词本核心：阅读时点词存生词，本机保存 + 用同步口令加密后写入私有仓库
// doomread-vocab（每台设备一个文件 vocab/<deviceId>.json），背单词空间用同一
// 口令解密两边合并。双路同步：手机走 GitHub（vocabGithub），文石连不了 VPN、
// 直连 GitHub 失败，走 Gitee（vocabGitee）；两边的传输代码按设备动态加载，
// 手机不加载 Gitee 代码、文石不加载 GitHub 代码。口令和 token 只存本机，
// 内容 AES-GCM 加密。离线先存本机，联网（保存时/打开时/恢复联网时）自动补传。

import { lowPerfDevice } from './perf'
import { lookupWord } from './lookup'

export { extractWord, sentenceAround, lookupWord, type DictResult } from './lookup'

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

export const VOCAB_REPO = 'doomread-vocab'
const VOCAB_KEY = 'doomread:vocab'
const DEVICE_KEY = 'doomread:deviceId'
const PASS_KEY = 'doomread:syncPassphrase'
const SYNC_KEY = 'doomread:vocabSync'
/** 加密分片大小（与背单词空间协议一致） */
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

const TOKEN_VALUE = /^[A-Za-z0-9][A-Za-z0-9_-]{15,}$/

function usableToken(v: string | undefined): string | undefined {
  if (!v || !TOKEN_VALUE.test(v)) return undefined
  if (/^x+$/i.test(v) || /^(your|example|placeholder)/i.test(v)) return undefined
  return v
}

/** 从导入文件/粘贴文本里提取 token：优先 GitHub token 串，
 *  其次 `token:` 行的值，再其次独立成行的长令牌串 */
export function extractToken(text: string): string | undefined {
  const gh = text.match(/github_pat_[A-Za-z0-9_]{20,}|ghp_[A-Za-z0-9]{20,}/)
  if (gh) return gh[0]
  const labeled = text.match(/(?:^|\n)\s*(?:[-*]\s*)?token\s*[:：]\s*`?([A-Za-z0-9][A-Za-z0-9_-]*)/i)
  const fromLabel = usableToken(labeled?.[1])
  if (fromLabel) return fromLabel
  for (const line of text.split('\n')) {
    const v = line.trim().replace(/^[-*]\s*/, '').replace(/^`+|`+$/g, '')
    if (v.length >= 24) {
      const found = usableToken(v)
      if (found) return found
    }
  }
  return undefined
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

export function toB64(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

/** 文本 → base64（Contents API 的 content 字段用，UTF-8 安全） */
export function textToB64(text: string): string {
  return toB64(enc.encode(text))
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

// ---------- 同步编排：传输层按设备二选一动态加载 ----------

/** 传输层接口：手机 GitHub / 文石 Gitee 各一份，只加载本机那份 */
export interface VocabTransport {
  /** 还没填好时的提示（人话）；填好了返回 null */
  missingConfigError(): string | null
  /** 把加密后的 payload 写入私有仓库的本机文件 vocab/<deviceId>.json */
  putVocabFile(payload: string): Promise<void>
}

async function loadTransport(): Promise<VocabTransport> {
  return lowPerfDevice() ? import('./vocabGitee') : import('./vocabGithub')
}

let syncing: Promise<boolean> | null = null

/** 上传本机全部生词（口令加密后写入私有仓库的本机文件）。无生词时跳过；
 *  没填口令/token 或失败都记状态。返回是否成功，失败不静默。 */
export function syncVocab(): Promise<boolean> {
  if (syncing) return syncing
  syncing = (async () => {
    const passphrase = getPassphrase()
    const list = loadVocab()
    if (list.length === 0) return false
    const state = loadSyncState()
    state.lastAttempt = Date.now()
    try {
      if (!passphrase) throw new Error('还没设同步口令')
      let transport: VocabTransport
      try {
        transport = await loadTransport()
      } catch {
        // 同步代码块没加载上（多半离线且还没缓存过）：生词已在本机，联网后补传
        throw new Error('同步没连上网，生词先存在本机，联网后打开应用或点立即同步补传')
      }
      const missing = transport.missingConfigError()
      if (missing) throw new Error(missing)
      const chunks = await encryptVocab(passphrase, list)
      const payload = JSON.stringify({ version: 1, device: deviceLabel(), updatedAt: Date.now(), count: list.length, chunks })
      await transport.putVocabFile(payload)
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

let onlineHooked = false

/** 打开应用时：补词义 + 重传续期（失败只记状态，不打扰阅读）。
 *  离线时打开的，恢复联网自动补传一次。 */
export function vocabOnOpen(translateEmail = '') {
  if (!getPassphrase() || loadVocab().length === 0) return
  if (!onlineHooked && typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    onlineHooked = true
    window.addEventListener('online', () => void syncVocab())
  }
  void fillMissingMeanings(translateEmail).then(() => syncVocab())
}
