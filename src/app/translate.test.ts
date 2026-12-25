import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  needsTranslation,
  resetEngineCooldowns,
  splitForTranslation,
  translateChunk,
  translationId,
  TRANSLATION_CACHE_VERSION,
} from './translate'

describe('needsTranslation', () => {
  it('英文片段需要翻译', () => {
    expect(needsTranslation('It was a bright cold day in April, and the clocks were striking thirteen.')).toBe(true)
  })
  it('中文片段不翻译', () => {
    expect(needsTranslation('今天晚上，很好的月光。我不见他，已是三十多年；今天见了，精神分外爽快。')).toBe(false)
  })
  it('太短的不翻译', () => {
    expect(needsTranslation('Chapter 1')).toBe(false)
  })
})

describe('splitForTranslation', () => {
  it('按段落切分并合并换行', () => {
    expect(splitForTranslation('First para\ncontinues here.\n\nSecond para.')).toEqual([
      'First para continues here.',
      'Second para.',
    ])
  })
  it('长段落按句切到上限内', () => {
    const text = Array.from({ length: 30 }, (_, i) => `Sentence number ${i} is here to fill space.`).join(' ')
    const parts = splitForTranslation(text, 200)
    expect(parts.length).toBeGreaterThan(1)
    expect(parts.every((p) => p.length <= 200)).toBe(true)
    expect(parts.join(' ')).toContain('Sentence number 29')
  })
})

describe('translationId', () => {
  it('同书同文稳定，不同文不同', () => {
    expect(translationId('book1', 'Hello world, this is text.')).toBe(translationId('book1', 'Hello world, this is text.'))
    expect(translationId('book1', 'Hello world, this is text.')).not.toBe(translationId('book1', 'Another fragment entirely.'))
    expect(translationId('book1', 'Hello world, this is text.')).not.toBe(translationId('book2', 'Hello world, this is text.'))
  })
  it('带缓存版本前缀，旧版（无前缀）缓存自动失效', () => {
    expect(TRANSLATION_CACHE_VERSION).toBeGreaterThanOrEqual(2)
    expect(translationId('book1', 'Hello world, this is text.')).toMatch(new RegExp(`^v${TRANSLATION_CACHE_VERSION}:book1:`))
  })
})

// ---------- 引擎顺序与兜底（mock fetch，不真联网） ----------

function jsonRes(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response
}

type Handler = (url: string, init?: RequestInit) => Promise<Response>

function mockFetch(handler: Handler) {
  const calls: { url: string; init?: RequestInit }[] = []
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    calls.push({ url: String(url), init })
    return handler(String(url), init)
  })
  return calls
}

const TEXT = 'It was a bright cold day in April.'

describe('translateChunk 引擎顺序', () => {
  beforeEach(() => resetEngineCooldowns())
  afterEach(() => vi.unstubAllGlobals())

  it('没填 key 时先走火山，成功就不碰其他引擎', async () => {
    const calls = mockFetch(async (url) => {
      if (url.includes('volcengine')) return jsonRes({ translation: '四月里一个晴朗寒冷的日子。' })
      throw new Error('should not be called: ' + url)
    })
    await expect(translateChunk(TEXT)).resolves.toBe('四月里一个晴朗寒冷的日子。')
    expect(calls).toHaveLength(1)
    expect(calls[0].url).toContain('translate.volcengine.com/crx/translate/v1')
    const body = JSON.parse(String(calls[0].init?.body))
    expect(body).toMatchObject({ source_language: 'en', target_language: 'zh', text: TEXT })
  })

  it('火山失败切 Google，Google 失败切 MyMemory（带额度邮箱）', async () => {
    const calls = mockFetch(async (url) => {
      if (url.includes('volcengine')) return jsonRes({}, 500)
      if (url.includes('googleapis')) return jsonRes({}, 429)
      if (url.includes('mymemory')) return jsonRes({ responseData: { translatedText: '四月里一个晴朗寒冷的日子。' } })
      throw new Error('unexpected ' + url)
    })
    await expect(translateChunk(TEXT, { email: 'a@b.com' })).resolves.toBe('四月里一个晴朗寒冷的日子。')
    expect(calls.map((c) => new URL(c.url).hostname)).toEqual([
      'translate.volcengine.com',
      'translate.googleapis.com',
      'api.mymemory.translated.net',
    ])
    expect(calls[2].url).toContain('de=a%40b.com')
  })

  it('失败的引擎进入冷却，下一块直接跳过不再等它', async () => {
    const calls = mockFetch(async (url) => {
      if (url.includes('volcengine')) throw new Error('network down')
      if (url.includes('googleapis')) return jsonRes([[['译文', TEXT]]])
      throw new Error('unexpected ' + url)
    })
    await expect(translateChunk(TEXT)).resolves.toBe('译文')
    await expect(translateChunk(TEXT)).resolves.toBe('译文')
    expect(calls.filter((c) => c.url.includes('volcengine'))).toHaveLength(1)
    expect(calls.filter((c) => c.url.includes('googleapis'))).toHaveLength(2)
  })

  it('填了 DeepSeek key 时优先走 DeepSeek，请求形状正确', async () => {
    const calls = mockFetch(async (url) => {
      if (url.includes('api.deepseek.com')) {
        return jsonRes({ choices: [{ message: { content: '四月里，一个晴朗而寒冷的日子。' } }] })
      }
      throw new Error('should not be called: ' + url)
    })
    await expect(translateChunk(TEXT, { deepseekKey: 'sk-test' })).resolves.toBe('四月里，一个晴朗而寒冷的日子。')
    expect(calls).toHaveLength(1)
    expect(calls[0].url).toBe('https://api.deepseek.com/chat/completions')
    const headers = calls[0].init?.headers as Record<string, string>
    expect(headers.Authorization).toBe('Bearer sk-test')
    const body = JSON.parse(String(calls[0].init?.body))
    expect(body.model).toBe('deepseek-chat')
    expect(body.messages[0].role).toBe('system')
    expect(body.messages[1]).toEqual({ role: 'user', content: TEXT })
  })

  it('DeepSeek 失败（key 无效）自动回退免费引擎', async () => {
    const calls = mockFetch(async (url) => {
      if (url.includes('api.deepseek.com')) return jsonRes({ error: { message: 'invalid key' } }, 401)
      if (url.includes('volcengine')) return jsonRes({ translation: '免费译文' })
      throw new Error('unexpected ' + url)
    })
    await expect(translateChunk(TEXT, { deepseekKey: 'sk-bad' })).resolves.toBe('免费译文')
    expect(calls.map((c) => new URL(c.url).hostname)).toEqual(['api.deepseek.com', 'translate.volcengine.com'])
  })

  it('全部引擎失败时抛错', async () => {
    mockFetch(async () => jsonRes({}, 503))
    await expect(translateChunk(TEXT, { deepseekKey: 'sk-test' })).rejects.toThrow()
  })

  it('MyMemory 垫底时超长块先切小再译', async () => {
    const long = Array.from({ length: 40 }, (_, i) => `Sentence number ${i} is here to fill space.`).join(' ')
    const calls = mockFetch(async (url) => {
      if (url.includes('volcengine') || url.includes('googleapis')) return jsonRes({}, 500)
      if (url.includes('mymemory')) {
        const q = new URL(url).searchParams.get('q') ?? ''
        expect(q.length).toBeLessThanOrEqual(450)
        return jsonRes({ responseData: { translatedText: '译' } })
      }
      throw new Error('unexpected ' + url)
    })
    const out = await translateChunk(long)
    expect(out).toContain('译')
    expect(calls.filter((c) => c.url.includes('mymemory')).length).toBeGreaterThan(1)
  })
})
