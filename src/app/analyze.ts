// AI 语境解析 / 长难句分析：用设置里填的 DeepSeek key（只存本机），
// 复用 translate.ts 的 DeepSeek 通道（超时/冷却同一套）。
// 没填 key 时直接抛 NoDeepSeekKeyError，界面提示去设置填；
// 免费翻译引擎做不了语境解析，不拿翻译冒充。
// 结果缓存本机 localStorage，重复点同一处不重复花 API 费用。

import { deepseekChat } from './translate'

export class NoDeepSeekKeyError extends Error {
  constructor() {
    super('no deepseek key')
    this.name = 'NoDeepSeekKeyError'
  }
}

const CACHE_KEY = 'doomread:aiAnalyzeCache'
const CACHE_MAX = 200

/** 缓存键：类型 + 内容哈希（与 translationId 同款双哈希，避免长文本当键） */
export function analyzeCacheId(kind: 'word' | 'sentence', text: string): string {
  let h1 = 0x811c9dc5
  let h2 = 0x01000193
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    h1 = Math.imul(h1 ^ c, 0x01000193)
    h2 = Math.imul(h2 + c, 0x85ebca6b)
  }
  return `${kind}:${(h1 >>> 0).toString(36)}${(h2 >>> 0).toString(36)}:${text.length}`
}

function readCache(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY) ?? '{}') as Record<string, string>
  } catch {
    return {}
  }
}

function writeCache(id: string, value: string): void {
  try {
    const cache = readCache()
    cache[id] = value
    const keys = Object.keys(cache)
    // 超上限时删最旧的一半（对象键按插入顺序），不让缓存无限长
    if (keys.length > CACHE_MAX) for (const k of keys.slice(0, keys.length - CACHE_MAX / 2)) delete cache[k]
    localStorage.setItem(CACHE_KEY, JSON.stringify(cache))
  } catch {
    // 缓存满了不影响使用
  }
}

/** 清掉模型偶尔带的 markdown 代码围栏和首尾空白 */
export function cleanAnalyzeOutput(raw: string): string {
  return raw
    .trim()
    .replace(/^```[a-z]*\n?/i, '')
    .replace(/\n?```$/, '')
    .trim()
}

const NO_PADDING = '直接给结论，不要开场白、不要垫话、不要复述问题，不要说「作为AI」之类的话。'

export function wordContextPrompt(word: string, sentence: string): { system: string; user: string } {
  return {
    system:
      `你是英语阅读助手。用简体中文解析一个英文单词在给定句子里的意思。` +
      `输出两部分，各一两句：先说这个词在这句话里是什么意思（结合语境，不要罗列词典所有义项），` +
      `再说为什么是这个意思（搭配、词性、上下文线索）。总共不超过 120 字。${NO_PADDING}`,
    user: `单词：${word}\n句子：${sentence}`,
  }
}

/** 选中文本以中文为主吗（决定长难句分析要不要带翻译） */
export function isMostlyChinese(text: string): boolean {
  const latin = (text.match(/[A-Za-z]/g) ?? []).length
  const cjk = (text.match(/[㐀-鿿]/g) ?? []).length
  return cjk > 0 && cjk >= latin
}

export function sentencePrompt(text: string): { system: string; user: string } {
  if (isMostlyChinese(text)) {
    return {
      system:
        `你是语文阅读助手。用简体中文分析用户选中的中文句子。` +
        `按三部分输出，每部分以「【主干】」「【结构】」「【难词】」开头：` +
        `主干说清谁做什么；结构说明分句/修饰成分之间的关系；难词点拨生僻词或典故，没有就写「无」。` +
        `结构清晰、不啰嗦，总共不超过 300 字。${NO_PADDING}`,
      user: text,
    }
  }
  return {
    system:
      `你是英语阅读助手，帮中文母语者读懂英文长难句。用简体中文输出，按四部分，` +
      `每部分以「【翻译】」「【主干】」「【结构】」「【难词】」开头：` +
      `翻译给整句自然的中文译文；主干指出主语、谓语、宾语/表语（带英文原词）；` +
      `结构说明从句、非谓语、插入语等修饰成分挂在哪里；难词点拨关键生词或短语在句中的意思，没有就写「无」。` +
      `结构清晰、不啰嗦，总共不超过 400 字。${NO_PADDING}`,
    user: text,
  }
}

async function runAnalyze(
  kind: 'word' | 'sentence',
  cacheText: string,
  prompt: { system: string; user: string },
  deepseekKey: string,
): Promise<string> {
  const key = deepseekKey.trim()
  if (!key) throw new NoDeepSeekKeyError()
  const id = analyzeCacheId(kind, cacheText)
  const cached = readCache()[id]
  if (cached) return cached
  const out = cleanAnalyzeOutput(await deepseekChat(prompt.system, prompt.user, key))
  if (!out) throw new Error('empty analyze result')
  writeCache(id, out)
  return out
}

/** 点词语境解析：单词 + 所在句子 → 简短中文解析 */
export function explainWordInContext(word: string, sentence: string, deepseekKey: string): Promise<string> {
  return runAnalyze('word', `${word.toLowerCase()}\n${sentence}`, wordContextPrompt(word, sentence), deepseekKey)
}

/** 长难句分析：选中文本 → 翻译/主干/结构/难词（中文选中则只做结构分析） */
export function analyzeSentence(text: string, deepseekKey: string): Promise<string> {
  const clean = text.replace(/\s+/g, ' ').trim()
  return runAnalyze('sentence', clean, sentencePrompt(clean), deepseekKey)
}
