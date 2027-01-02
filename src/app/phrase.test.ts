import { describe, expect, it, vi } from 'vitest'
import { cleanPhrase, phraseKey, savePhrase, validatePhrase } from './phrase'
import type { VocabEntry } from './vocab'

describe('cleanPhrase', () => {
  it('去掉首尾标点引号、合并空白', () => {
    expect(cleanPhrase('  “take  care\nof,” ')).toBe('take care of')
    expect(cleanPhrase('(in spite of)')).toBe('in spite of')
  })
  it('词内撇号和连字符保留', () => {
    expect(cleanPhrase("don't give up,")).toBe("don't give up")
    expect(cleanPhrase('well-known fact.')).toBe('well-known fact')
  })
})

describe('validatePhrase', () => {
  it('正常短语通过', () => {
    expect(validatePhrase('take care of')).toBeNull()
    expect(validatePhrase('in spite of the rain')).toBeNull()
  })
  it('纯中文和中英混排不存', () => {
    expect(validatePhrase('照顾好自己')).toBe('notEnglish')
    expect(validatePhrase('take care 照顾')).toBe('notEnglish')
    expect(validatePhrase('123')).toBe('notEnglish')
  })
  it('过长、词太多、整句不存', () => {
    expect(validatePhrase('a '.repeat(50).trim())).toBe('tooLong') // >80 字符
    expect(validatePhrase('one two three four five six seven eight nine ten eleven twelve thirteen')).toBe('tooLong')
    expect(validatePhrase('She left early. He stayed')).toBe('tooLong')
  })
  it('空选区', () => {
    expect(validatePhrase('')).toBe('empty')
  })
})

describe('phraseKey', () => {
  it('大小写和空白归一', () => {
    expect(phraseKey('Take  Care of')).toBe(phraseKey('take care of'))
  })
})

const base = {
  raw: '“take care of,”',
  fullText: 'Please take care of yourself while I am away. See you soon.',
  start: 7,
  end: 20,
  bookTitle: 'Foster',
}
const entry = (word: string): VocabEntry => ({ word, sentence: 's', bookTitle: 'b', savedAt: 1, device: '手机' })

describe('savePhrase', () => {
  it('存入条目：短语原文/释义/例句/书名，无音标字段', async () => {
    const add = vi.fn(() => true)
    const sync = vi.fn(async () => true)
    const r = await savePhrase(base, { translate: async () => '照顾', add, list: () => [], sync })
    expect(r).toBe('saved')
    expect(add).toHaveBeenCalledWith({
      word: 'take care of',
      meaning: '照顾',
      sentence: 'Please take care of yourself while I am away.',
      bookTitle: 'Foster',
    })
    expect(sync).toHaveBeenCalled()
  })
  it('重复短语（大小写不同）不重复存、不调翻译', async () => {
    const translate = vi.fn(async () => '照顾')
    const add = vi.fn(() => true)
    const r = await savePhrase(base, { translate, add, list: () => [entry('Take Care Of')] })
    expect(r).toBe('already')
    expect(translate).not.toHaveBeenCalled()
    expect(add).not.toHaveBeenCalled()
  })
  it('翻译失败仍存下，释义留空', async () => {
    const add = vi.fn((_e: Omit<VocabEntry, 'savedAt' | 'device'>) => true)
    const r = await savePhrase(base, {
      translate: async () => {
        throw new Error('offline')
      },
      add,
      list: () => [],
      sync: async () => false,
    })
    expect(r).toBe('saved')
    expect(add.mock.calls[0]![0].meaning).toBeUndefined()
  })
  it('译文和原文一样时不当释义', async () => {
    const add = vi.fn((_e: Omit<VocabEntry, 'savedAt' | 'device'>) => true)
    await savePhrase(base, { translate: async () => 'take care of', add, list: () => [], sync: async () => true })
    expect(add.mock.calls[0]![0].meaning).toBeUndefined()
  })
  it('太长/中文直接拒绝，不存不译', async () => {
    const translate = vi.fn(async () => 'x')
    const add = vi.fn(() => true)
    expect(await savePhrase({ ...base, raw: '照顾好自己' }, { translate, add, list: () => [] })).toBe('notEnglish')
    expect(await savePhrase({ ...base, raw: 'word '.repeat(30) }, { translate, add, list: () => [] })).toBe('tooLong')
    expect(translate).not.toHaveBeenCalled()
    expect(add).not.toHaveBeenCalled()
  })
  it('本机保存抛错返回 failed，不假装成功', async () => {
    const r = await savePhrase(base, {
      translate: async () => '照顾',
      add: () => {
        throw new Error('quota')
      },
      list: () => [],
    })
    expect(r).toBe('failed')
  })
})
