import { describe, expect, it } from 'vitest'
import { needsTranslation, splitForTranslation, translationId } from './translate'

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
})
