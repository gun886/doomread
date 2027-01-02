// 存短语：选中英文词组/搭配存进现有生词系统（与单词同一条目结构、
// 同一条 Gitee 同步通道）。短语放在 word 字段（可含空格），phonetic
// 缺省，背单词空间按普通条目显示复习即可。释义用现有翻译通道自动译
// （DeepSeek 优先的既有顺序），译不出先存下，之后 fillMissingMeanings
// 联网补（lookupWord 对短语会退回整段翻译）。

import { sentenceAround } from './lookup'
import { translateChunk } from './translate'
import { addVocab, loadVocab, syncVocab, type VocabEntry } from './vocab'

export const PHRASE_MAX_LEN = 80
export const PHRASE_MAX_WORDS = 12

/** 清理选中文本：合并空白、去掉首尾标点/引号/括号，词内撇号连字符保留 */
export function cleanPhrase(raw: string): string {
  return raw
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[\s"'“”‘’«»「」『』()[\]{}<>.,;:!?…—–\-*·/\\|]+/, '')
    .replace(/[\s"'“”‘’«»「」『』()[\]{}<>.,;:!?…—–\-*·/\\|]+$/, '')
    .trim()
}

export type PhraseReject = 'empty' | 'tooLong' | 'notEnglish'

/** 校验清理后的短语：纯中文/无英文不存；过长或整句不存（建议解析/高亮） */
export function validatePhrase(phrase: string): PhraseReject | null {
  if (!phrase) return 'empty'
  if (!/[A-Za-z]/.test(phrase) || /[㐀-鿿豈-﫿]/.test(phrase)) return 'notEnglish'
  if (phrase.length > PHRASE_MAX_LEN) return 'tooLong'
  if (phrase.split(' ').length > PHRASE_MAX_WORDS) return 'tooLong'
  // 句中出现句末标点说明选了整句以上，不当短语存
  if (/[.!?…。！？]/.test(phrase)) return 'tooLong'
  return null
}

/** 去重键：大小写不敏感、空白归一 */
export function phraseKey(phrase: string): string {
  return phrase.replace(/\s+/g, ' ').trim().toLowerCase()
}

export type SavePhraseResult = 'saved' | 'already' | 'tooLong' | 'notEnglish' | 'empty' | 'failed'

interface PhraseDeps {
  translate: (text: string) => Promise<string>
  add: (entry: Omit<VocabEntry, 'savedAt' | 'device'>) => boolean
  list: () => VocabEntry[]
  sync: () => Promise<boolean>
}

export async function savePhrase(
  input: {
    raw: string
    /** 全文与选区偏移（取出处例句用） */
    fullText: string
    start: number
    end: number
    bookTitle: string
    translateEmail?: string
    deepseekKey?: string
  },
  deps?: Partial<PhraseDeps>,
): Promise<SavePhraseResult> {
  const phrase = cleanPhrase(input.raw)
  const reject = validatePhrase(phrase)
  if (reject) return reject

  const list = deps?.list ?? loadVocab
  if (list().some((e) => phraseKey(e.word) === phraseKey(phrase))) return 'already'

  const translate =
    deps?.translate ??
    ((text: string) => translateChunk(text, { email: input.translateEmail ?? '', deepseekKey: input.deepseekKey ?? '' }))
  let meaning: string | undefined
  try {
    const zh = (await translate(phrase)).trim()
    if (zh && phraseKey(zh) !== phraseKey(phrase)) meaning = zh
  } catch {
    // 译不出先存下，释义留空，联网后补
  }

  const add = deps?.add ?? addVocab
  let added: boolean
  try {
    added = add({
      word: phrase,
      meaning,
      sentence: sentenceAround(input.fullText, input.start, input.end),
      bookTitle: input.bookTitle,
    })
  } catch {
    return 'failed'
  }
  if (!added) return 'already'
  void (deps?.sync ?? syncVocab)()
  return 'saved'
}
