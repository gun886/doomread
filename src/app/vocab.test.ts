import { describe, expect, it } from 'vitest'
import { CHUNK_SIZE, decryptVocab, encryptVocab, extractToken, extractWord, keyPrefix, sentenceAround, type VocabEntry } from './vocab'

describe('extractWord', () => {
  it('提取点击处的英文词', () => {
    const text = 'The quick brown fox jumps.'
    expect(extractWord(text, 6)?.word).toBe('quick')
    expect(extractWord(text, 4)?.word).toBe('quick')
  })
  it('中文和标点不提取', () => {
    expect(extractWord('你好世界。', 1)).toBeUndefined()
    expect(extractWord('Hello, world', 5)?.word).toBe('Hello') // 光标落在词尾标点时取前面的词
  })
  it('连字符和撇号保留在词内', () => {
    expect(extractWord("a well-known fact, don't stop", 5)?.word).toBe('well-known')
    expect(extractWord("a well-known fact, don't stop", 20)?.word).toBe("don't")
  })
})

describe('sentenceAround', () => {
  it('取单词所在句子', () => {
    const text = 'First sentence here. The target word appears now! Third one follows.'
    const at = text.indexOf('target')
    expect(sentenceAround(text, at, at + 6)).toBe('The target word appears now!')
  })
})

describe('加密同步协议', () => {
  const list: VocabEntry[] = [
    { word: 'serendipity', meaning: '意外发现珍宝的运气', sentence: 'A moment of serendipity.', bookTitle: 'Test', savedAt: 1, device: '手机' },
  ]
  it('加密分片后可解密往返', async () => {
    const chunks = await encryptVocab('test-passphrase-123', list)
    expect(chunks.every((c) => c.length <= CHUNK_SIZE)).toBe(true)
    expect(chunks.join('')).not.toContain('serendipity')
    await expect(decryptVocab('test-passphrase-123', chunks)).resolves.toEqual(list)
  })
  it('口令错误解密失败', async () => {
    const chunks = await encryptVocab('right-pass', list)
    await expect(decryptVocab('wrong-pass', chunks)).rejects.toThrow()
  })
  it('key 前缀由口令哈希派生且稳定', async () => {
    const a = await keyPrefix('abc')
    expect(a).toBe(await keyPrefix('abc'))
    expect(a).toMatch(/^v1:[0-9a-f]{32}:$/)
    expect(a).not.toBe(await keyPrefix('abd'))
  })
  it('大词表分片', async () => {
    const big: VocabEntry[] = Array.from({ length: 500 }, (_, i) => ({
      word: `word${i}`,
      sentence: `Sentence number ${i} with some extra words to make it longer.`,
      bookTitle: 'Big Book',
      savedAt: i,
      device: '文石',
    }))
    const chunks = await encryptVocab('pass', big)
    expect(chunks.length).toBeGreaterThan(1)
    await expect(decryptVocab('pass', chunks)).resolves.toEqual(big)
  })
})

describe('extractToken', () => {
  it('优先解析 token: 行的值', () => {
    const fake = 'fake-token-00000000000000000000'
    const standalone = 'standalone-fake-1111111111111111'
    expect(extractToken(`# 说明\n\n${standalone}\n\ntoken: ${fake}\n`)).toBe(fake)
    expect(extractToken(`token：\`${fake}\``)).toBe(fake)
  })
  it('没有 token: 行时提取独立成行的长令牌串', () => {
    const fake = 'fake-token-00000000000000000000'
    expect(extractToken(`# 把下面这行导入\n\n${fake}\n`)).toBe(fake)
  })
  it('没填 token 或还是占位符时返回 undefined', () => {
    expect(extractToken('# 把 token 填在这里')).toBeUndefined()
    expect(extractToken('token: \n')).toBeUndefined()
    expect(extractToken('token: xxxxxxxxxxxxxxxx')).toBeUndefined()
  })
})
