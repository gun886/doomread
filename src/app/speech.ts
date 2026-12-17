// 听读：用浏览器自带的 speechSynthesis 逐句朗读当前帖子，读到哪句高亮哪句。
// 逐句发 utterance 是为了高亮同步可靠（iOS 的 boundary 事件不靠谱）；
// 暂停不用 speechSynthesis.pause（iOS 上经常失灵），而是 cancel 后记住位置，继续时从该处重读。
// 只读原文帖子，译文帖子不参与。同一时间只有一条帖子在读。

import { useSyncExternalStore } from 'react'

export const SPEECH_RATES = [0.75, 1, 1.25, 1.5] as const

/** 帖子里一段可朗读的原文：块内 [start, start+text.length) */
export interface SpeakPiece {
  blockId: string
  start: number
  text: string
}

export interface SpeakableDoc {
  text: string
  pieces: { blockId: string; blockStart: number; textStart: number; length: number }[]
}

export interface Sentence {
  start: number
  end: number
}

/** 把帖子的标题/段落/引用拼成一篇可朗读文本，段间空行分隔，并保留与原文块的偏移映射 */
export function buildSpeakable(pieces: SpeakPiece[]): SpeakableDoc {
  const kept = pieces.filter((p) => p.text.trim().length > 0)
  const mapped: SpeakableDoc['pieces'] = []
  let text = ''
  for (const p of kept) {
    if (text) text += '\n\n'
    mapped.push({ blockId: p.blockId, blockStart: p.start, textStart: text.length, length: p.text.length })
    text += p.text
  }
  return { text, pieces: mapped }
}

/** 块内偏移 → 可朗读文本偏移；不在这条帖子的可朗读范围内返回 undefined */
export function blockOffsetToText(doc: SpeakableDoc, blockId: string, offset: number): number | undefined {
  for (const p of doc.pieces) {
    if (p.blockId === blockId && offset >= p.blockStart && offset <= p.blockStart + p.length) {
      return p.textStart + (offset - p.blockStart)
    }
  }
  return undefined
}

/** 可朗读文本区间 → 各块内的区间（高亮用，一句可能跨段） */
export function textRangeToBlocks(doc: SpeakableDoc, start: number, end: number): { blockId: string; start: number; end: number }[] {
  const out: { blockId: string; start: number; end: number }[] = []
  for (const p of doc.pieces) {
    const a = Math.max(start, p.textStart)
    const b = Math.min(end, p.textStart + p.length)
    if (a < b) out.push({ blockId: p.blockId, start: p.blockStart + (a - p.textStart), end: p.blockStart + (b - p.textStart) })
  }
  return out
}

const ABBREV = new Set([
  'mr', 'mrs', 'ms', 'dr', 'st', 'vs', 'etc', 'prof', 'sr', 'jr', 'fig', 'no', 'vol', 'pp', 'ed', 'al',
  'e.g', 'i.e', 'u.s', 'u.k', 'a.m', 'p.m', 'approx', 'dept', 'est', 'inc', 'ltd', 'co', 'mt', 'ft',
])
const CLOSERS = new Set([...'"\'”’）)】]」』'])
const MAX_UTTERANCE = 240

/** 按句切分，返回每句在原文中的 [start, end)。英文缩写、小数、首字母缩写不误切；超长句在分句处再切。 */
export function splitSentences(text: string): Sentence[] {
  const out: Sentence[] = []
  let start = 0
  const push = (end: number) => {
    // 去掉句首尾空白，空句不收
    let a = start
    let b = end
    while (a < b && /\s/.test(text[a])) a++
    while (b > a && /\s/.test(text[b - 1])) b--
    if (a < b) out.push(...chunkLong(text, a, b))
    start = end
  }
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (c === '\n') {
      push(i)
      continue
    }
    if (!'.!?…。！？'.includes(c)) continue
    // 省略号 ... / . . . 整体算一个句末
    let j = i
    if (c === '.') while (j + 1 < text.length && text[j + 1] === '.') j++
    if (c === '.' && j === i) {
      const prev = text[i - 1] ?? ''
      const next = text[i + 1] ?? ''
      if (/\d/.test(prev) && /\d/.test(next)) continue // 小数 3.14
      const word = /([A-Za-z]+(?:\.[A-Za-z]+)*)$/.exec(text.slice(Math.max(0, i - 12), i))?.[1]?.toLowerCase()
      if (word && ABBREV.has(word)) continue
      if (/^[A-Z]$/.test(prev) && !/[A-Za-z]/.test(text[i - 2] ?? '')) continue // 首字母缩写 J. R. R.
    }
    // 句末标点后跟的引号/括号算进本句
    let k = j + 1
    while (k < text.length && CLOSERS.has(text[k])) k++
    const after = text[k] ?? ''
    // 英文句末后要跟空白或结尾才算断句（避免切开网址、文件名之类）；中文标点后直接断
    if ('.!?…'.includes(c) && after && !/\s/.test(after)) continue
    push(k)
    i = k - 1
  }
  push(text.length)
  return out
}

/** 超过上限的长句在逗号/分号/空格处切开，避免单条 utterance 太长（Chrome 长句会中途停） */
function chunkLong(text: string, start: number, end: number): Sentence[] {
  if (end - start <= MAX_UTTERANCE) return [{ start, end }]
  const out: Sentence[] = []
  let a = start
  while (end - a > MAX_UTTERANCE) {
    const limit = a + MAX_UTTERANCE
    let cut = -1
    for (let i = limit; i > a + 40; i--) {
      if (',;:、，；：'.includes(text[i - 1])) {
        cut = i
        break
      }
    }
    if (cut < 0) {
      const sp = text.lastIndexOf(' ', limit)
      cut = sp > a + 40 ? sp : limit
    }
    let b = cut
    while (b > a && /\s/.test(text[b - 1])) b--
    if (b > a) out.push({ start: a, end: b })
    a = cut
    while (a < end && /\s/.test(text[a])) a++
  }
  if (a < end) out.push({ start: a, end })
  return out
}

/** offset 落在哪一句（落在句间空白时取下一句）；超出末尾返回最后一句 */
export function sentenceIndexAt(sentences: Sentence[], offset: number): number {
  for (let i = 0; i < sentences.length; i++) {
    if (offset < sentences[i].end) return i
  }
  return sentences.length - 1
}

const WORD_CHAR = /[\p{L}\p{N}]/u
const CJK_CHAR = /[㐀-鿿぀-ヿ가-힯]/

/** 点中某个位置时，从它所在单词的开头读起；点在空白/标点上则从下一个词读起。中文逐字，不回退。 */
export function wordStartAt(text: string, offset: number): number {
  let i = Math.min(Math.max(offset, 0), text.length)
  while (i < text.length && !WORD_CHAR.test(text[i])) i++
  if (i >= text.length) return text.length
  if (CJK_CHAR.test(text[i])) return i
  while (i > 0 && (WORD_CHAR.test(text[i - 1]) || ((text[i - 1] === "'" || text[i - 1] === '’' || text[i - 1] === '-') && WORD_CHAR.test(text[i - 2] ?? '')))) i--
  return i
}

/** 按文字构成猜朗读语言：中文原文用中文读，英文用英文读 */
export function detectLang(text: string): string {
  const kana = (text.match(/[぀-ヿ]/g) ?? []).length
  const hangul = (text.match(/[가-힯]/g) ?? []).length
  const han = (text.match(/[㐀-鿿]/g) ?? []).length
  const latin = (text.match(/[A-Za-z]/g) ?? []).length
  if (kana > 0 && kana >= han) return 'ja-JP'
  if (hangul > 0 && hangul >= han) return 'ko-KR'
  if (han >= 4 && han * 2 >= latin) return 'zh-CN'
  return 'en-US'
}

// ---------- 朗读控制器（全局单例） ----------

export interface SpeechState {
  postId: string
  status: 'playing' | 'paused'
  /** 当前句在可朗读文本中的区间（高亮用） */
  sentenceStart: number
  sentenceEnd: number
  /** 当前 utterance 的起始偏移（暂停后从这里继续；点词开始时是那个词） */
  charOffset: number
  rate: number
}

interface Session {
  postId: string
  doc: SpeakableDoc
  sentences: Sentence[]
  lang: string
}

let state: SpeechState | null = null
let session: Session | null = null
let generation = 0
const listeners = new Set<() => void>()

function emit(next: SpeechState | null) {
  state = next
  listeners.forEach((fn) => fn())
}

export function speechSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined'
}

export function getSpeechState(): SpeechState | null {
  return state
}

export function useSpeechState(): SpeechState | null {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    getSpeechState,
    () => null,
  )
}

function pickVoice(lang: string): SpeechSynthesisVoice | undefined {
  const voices = window.speechSynthesis.getVoices()
  return (
    voices.find((v) => v.lang.toLowerCase() === lang.toLowerCase()) ??
    voices.find((v) => v.lang.toLowerCase().startsWith(lang.slice(0, 2).toLowerCase()))
  )
}

/** 从 offset（先对齐到词首）开始读这条帖子，读完本条即停。另一条在读时先停掉它。 */
export function startSpeech(postId: string, doc: SpeakableDoc, offset: number, rate: number) {
  if (!speechSupported()) return
  const sentences = splitSentences(doc.text)
  if (sentences.length === 0) return
  session = { postId, doc, sentences, lang: detectLang(doc.text) }
  speakFrom(wordStartAt(doc.text, offset), rate)
}

function speakFrom(offset: number, rate: number) {
  if (!session) return
  const gen = ++generation
  window.speechSynthesis.cancel()
  const idx = sentenceIndexAt(session.sentences, offset)
  const sentence = session.sentences[idx]
  if (!sentence || offset >= session.doc.text.length) {
    emit(null)
    session = null
    return
  }
  const from = Math.max(offset, sentence.start)
  const spoken = session.doc.text.slice(from, sentence.end).replace(/\s*\n\s*/g, ' ').trim()
  emit({ postId: session.postId, status: 'playing', sentenceStart: sentence.start, sentenceEnd: sentence.end, charOffset: from, rate })
  if (!/[\p{L}\p{N}]/u.test(spoken)) {
    // 纯标点的一句（场景分隔之类）跳过
    speakFrom(sentence.end, rate)
    return
  }
  const utter = new SpeechSynthesisUtterance(spoken)
  utter.lang = session.lang
  utter.rate = rate
  const voice = pickVoice(session.lang)
  if (voice) utter.voice = voice
  utter.onend = () => {
    if (gen !== generation || !session) return
    if (idx + 1 >= session.sentences.length) {
      emit(null)
      session = null
    } else {
      speakFrom(session.sentences[idx + 1].start, rate)
    }
  }
  utter.onerror = (e) => {
    if (gen !== generation) return
    if (e.error === 'interrupted' || e.error === 'canceled') return
    emit(null)
    session = null
  }
  window.speechSynthesis.speak(utter)
}

export function pauseSpeech() {
  if (!state || state.status !== 'playing') return
  generation++
  window.speechSynthesis.cancel()
  emit({ ...state, status: 'paused' })
}

export function resumeSpeech() {
  if (!state || state.status !== 'paused' || !session) return
  speakFrom(state.charOffset, state.rate)
}

/** 停掉朗读；传 postId 时只停那一条（帖子卸载时用，不误停别的帖子） */
export function stopSpeech(postId?: string) {
  if (!state) return
  if (postId && state.postId !== postId) return
  generation++
  if (speechSupported()) window.speechSynthesis.cancel()
  emit(null)
  session = null
}

/** 改语速：正在读时从当前 utterance 起点按新语速重读本句 */
export function setSpeechRate(rate: number) {
  if (!state) return
  if (state.status === 'playing') speakFrom(state.charOffset, rate)
  else emit({ ...state, rate })
}
