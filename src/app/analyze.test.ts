import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  analyzeCacheId,
  analyzeSentence,
  cleanAnalyzeOutput,
  explainWordInContext,
  isMostlyChinese,
  NoDeepSeekKeyError,
  sentencePrompt,
  wordContextPrompt,
} from './analyze'
import { resetEngineCooldowns } from './translate'

describe('prompt 构造', () => {
  it('语境解析 prompt 带单词和句子，要求简洁中文', () => {
    const p = wordContextPrompt('foster', 'They sent her to foster with relatives.')
    expect(p.user).toContain('foster')
    expect(p.user).toContain('They sent her to foster with relatives.')
    expect(p.system).toContain('简体中文')
    expect(p.system).toContain('不要垫话')
  })

  it('英文长难句 prompt 含翻译/主干/结构/难词四部分', () => {
    const p = sentencePrompt('The book that she had been reading for weeks finally ended.')
    for (const part of ['【翻译】', '【主干】', '【结构】', '【难词】']) expect(p.system).toContain(part)
  })

  it('中文选中只做结构分析，不带翻译部分', () => {
    const p = sentencePrompt('我不见他，已是三十多年；今天见了，精神分外爽快。')
    expect(p.system).toContain('【主干】')
    expect(p.system).not.toContain('【翻译】')
  })

  it('isMostlyChinese 判断', () => {
    expect(isMostlyChinese('今天晚上，很好的月光。')).toBe(true)
    expect(isMostlyChinese('It was a bright cold day in April.')).toBe(false)
    expect(isMostlyChinese('')).toBe(false)
  })
})

describe('缓存键与输出清理', () => {
  it('同内容稳定、不同内容/类型不同', () => {
    expect(analyzeCacheId('word', 'foster\nsentence')).toBe(analyzeCacheId('word', 'foster\nsentence'))
    expect(analyzeCacheId('word', 'foster\nsentence')).not.toBe(analyzeCacheId('word', 'foster\nother'))
    expect(analyzeCacheId('word', 'same')).not.toBe(analyzeCacheId('sentence', 'same'))
  })

  it('清掉 markdown 代码围栏', () => {
    expect(cleanAnalyzeOutput('```\n【翻译】你好\n```')).toBe('【翻译】你好')
    expect(cleanAnalyzeOutput('  【主干】x  ')).toBe('【主干】x')
  })
})

// ---------- 调用与缓存（mock fetch/localStorage，不真联网） ----------

function mockStorage() {
  const map = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  })
  return map
}

describe('explainWordInContext / analyzeSentence', () => {
  beforeEach(() => {
    resetEngineCooldowns()
    mockStorage()
  })
  afterEach(() => vi.unstubAllGlobals())

  it('没填 key 直接抛 NoDeepSeekKeyError，不发请求', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    await expect(explainWordInContext('foster', 'A sentence.', '')).rejects.toBeInstanceOf(NoDeepSeekKeyError)
    await expect(analyzeSentence('A long sentence here.', '  ')).rejects.toBeInstanceOf(NoDeepSeekKeyError)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('有 key 时调 DeepSeek，结果缓存后第二次不再请求', async () => {
    let calls = 0
    vi.stubGlobal('fetch', async (url: string) => {
      calls++
      expect(url).toContain('api.deepseek.com')
      return {
        ok: true,
        status: 200,
        json: async () => ({ choices: [{ message: { content: '寄养。foster 在这里是动词。' } }] }),
      } as Response
    })
    const first = await explainWordInContext('foster', 'They sent her to foster.', 'sk-test')
    const second = await explainWordInContext('foster', 'They sent her to foster.', 'sk-test')
    expect(first).toContain('寄养')
    expect(second).toBe(first)
    expect(calls).toBe(1)
  })

  it('长难句分析走同一通道并缓存', async () => {
    let calls = 0
    vi.stubGlobal('fetch', async () => {
      calls++
      return {
        ok: true,
        status: 200,
        json: async () => ({ choices: [{ message: { content: '【翻译】……【主干】……' } }] }),
      } as Response
    })
    const text = 'The book that she had been reading for weeks finally ended.'
    expect(await analyzeSentence(text, 'sk-test')).toContain('【翻译】')
    expect(await analyzeSentence(text, 'sk-test')).toContain('【翻译】')
    expect(calls).toBe(1)
  })

  it('DeepSeek 失败抛错且不写缓存（可重试）', async () => {
    vi.stubGlobal('fetch', async () => ({ ok: false, status: 500, json: async () => ({}) }) as Response)
    await expect(analyzeSentence('Some sentence to analyze.', 'sk-test')).rejects.toThrow()
    expect(localStorage.getItem('doomread:aiAnalyzeCache')).toBeNull()
  })
})
