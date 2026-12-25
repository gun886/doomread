// 点词查单词：提取单词 + 查词义/音标。手机和文石都用，
// 与生词同步代码分开，查词不加载同步那块，省内存。

import { translateChunk } from './translate'

const DICT_KEY = 'doomread:dictCache'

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
export async function lookupWord(word: string, translateEmail = '', deepseekKey = ''): Promise<DictResult> {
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
            out.meaning = await translateChunk(defs.join('; '), { email: translateEmail, deepseekKey })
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
      const zh = await translateChunk(word, { email: translateEmail, deepseekKey })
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

