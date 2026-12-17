import { describe, expect, it } from 'vitest'
import {
  blockOffsetToText,
  buildSpeakable,
  detectLang,
  sentenceIndexAt,
  splitSentences,
  textRangeToBlocks,
  wordStartAt,
} from './speech'

const texts = (s: string) => splitSentences(s).map((x) => s.slice(x.start, x.end))

describe('splitSentences', () => {
  it('英文按句切分', () => {
    expect(texts('It was a bright day. The clocks struck thirteen! Did anyone notice?')).toEqual([
      'It was a bright day.',
      'The clocks struck thirteen!',
      'Did anyone notice?',
    ])
  })

  it('缩写、小数、首字母不误切', () => {
    expect(texts('Dr. Smith paid 3.14 dollars, e.g. in cash. J. R. R. Tolkien wrote it.')).toEqual([
      'Dr. Smith paid 3.14 dollars, e.g. in cash.',
      'J. R. R. Tolkien wrote it.',
    ])
  })

  it('句末引号算进本句', () => {
    expect(texts('"Come here," she said. "Now." He left.')).toEqual(['"Come here," she said.', '"Now."', 'He left.'])
  })

  it('段落和换行是断句点', () => {
    expect(texts('Chapter One\n\nIt began quietly\nand ended loud.')).toEqual(['Chapter One', 'It began quietly', 'and ended loud.'])
  })

  it('中文按句号切分', () => {
    expect(texts('今天晚上，很好的月光。我不见他，已是三十多年；今天见了，精神分外爽快。才知道以前的三十多年，全是发昏！')).toEqual([
      '今天晚上，很好的月光。',
      '我不见他，已是三十多年；今天见了，精神分外爽快。',
      '才知道以前的三十多年，全是发昏！',
    ])
  })

  it('没有句末标点的片段也是一句', () => {
    expect(texts('just a fragment without an end')).toEqual(['just a fragment without an end'])
  })

  it('超长句在分句处切开且不丢字', () => {
    const s = Array.from({ length: 40 }, (_, i) => `clause number ${i} keeps going`).join(', ') + '.'
    const parts = texts(s)
    expect(parts.length).toBeGreaterThan(1)
    expect(parts.every((p) => p.length <= 240)).toBe(true)
    expect(parts.join(' ')).toContain('clause number 39')
  })
})

describe('wordStartAt', () => {
  const s = "Hello, don't stop believin' now"
  it('点在词中间回到词首', () => {
    expect(wordStartAt(s, s.indexOf('stop') + 2)).toBe(s.indexOf('stop'))
  })
  it('撇号算词的一部分', () => {
    expect(wordStartAt(s, s.indexOf("don't") + 4)).toBe(s.indexOf("don't"))
  })
  it('点在标点/空白上跳到下一个词', () => {
    expect(wordStartAt(s, 5)).toBe(s.indexOf("don't"))
    expect(wordStartAt(s, 6)).toBe(s.indexOf("don't"))
  })
  it('中文逐字不回退', () => {
    expect(wordStartAt('今天晚上月光好', 3)).toBe(3)
  })
})

describe('sentenceIndexAt', () => {
  const s = 'One here. Two here. Three here.'
  const sentences = splitSentences(s)
  it('落在句内和句间空白', () => {
    expect(sentenceIndexAt(sentences, 2)).toBe(0)
    expect(sentenceIndexAt(sentences, 9)).toBe(1) // 第一句后的空格
    expect(sentenceIndexAt(sentences, s.length)).toBe(2)
  })
})

describe('buildSpeakable 与偏移映射', () => {
  const doc = buildSpeakable([
    { blockId: 'title', start: 0, text: 'Chapter One' },
    { blockId: 'b1', start: 100, text: 'First para here.' },
    { blockId: 'b2', start: 0, text: 'Second para. More text.' },
  ])
  it('段间空行拼接', () => {
    expect(doc.text).toBe('Chapter One\n\nFirst para here.\n\nSecond para. More text.')
  })
  it('块内偏移换算到文本偏移', () => {
    expect(blockOffsetToText(doc, 'b1', 106)).toBe(doc.text.indexOf('para here'))
    expect(blockOffsetToText(doc, 'b1', 50)).toBeUndefined()
    expect(blockOffsetToText(doc, 'nope', 0)).toBeUndefined()
  })
  it('文本区间换算回块内区间，跨段拆开', () => {
    const start = doc.text.indexOf('here.')
    const end = doc.text.indexOf('More')
    expect(textRangeToBlocks(doc, start, end)).toEqual([
      { blockId: 'b1', start: 111, end: 116 },
      { blockId: 'b2', start: 0, end: 13 },
    ])
  })
})

describe('detectLang', () => {
  it('英文原文用英文读', () => {
    expect(detectLang('It was a bright cold day in April.')).toBe('en-US')
  })
  it('中文原文用中文读', () => {
    expect(detectLang('今天晚上，很好的月光。我不见他，已是三十多年。')).toBe('zh-CN')
  })
})

// ---------- 朗读控制器（假 speechSynthesis） ----------
import { afterEach, beforeEach, vi } from 'vitest'
import { getSpeechState, pauseSpeech, resumeSpeech, setSpeechRate, startSpeech, stopSpeech } from './speech'

class FakeUtterance {
  lang = ''
  rate = 1
  voice: unknown
  onend: (() => void) | null = null
  onerror: ((e: { error: string }) => void) | null = null
  text: string
  constructor(text: string) {
    this.text = text
  }
}

describe('朗读控制器', () => {
  let spoken: FakeUtterance[]
  const doc = buildSpeakable([{ blockId: 'b', start: 0, text: 'Hello brave new world. Second sentence here.' }])

  beforeEach(() => {
    spoken = []
    vi.stubGlobal('window', {
      speechSynthesis: { cancel: vi.fn(), speak: (u: FakeUtterance) => spoken.push(u), getVoices: () => [] },
    })
    vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance)
  })
  afterEach(() => {
    stopSpeech()
    vi.unstubAllGlobals()
  })

  it('点词从该词开始读，逐句推进，读完本条即停', () => {
    startSpeech('p1', doc, doc.text.indexOf('brave') + 2, 1)
    expect(spoken.map((u) => u.text)).toEqual(['brave new world.'])
    expect(getSpeechState()).toMatchObject({ postId: 'p1', status: 'playing', sentenceStart: 0 })
    spoken[0].onend?.()
    expect(spoken.map((u) => u.text)).toEqual(['brave new world.', 'Second sentence here.'])
    spoken[1].onend?.()
    expect(getSpeechState()).toBeNull()
    expect(spoken).toHaveLength(2) // 不自动接下一条
  })

  it('暂停记住位置，继续从该处重读', () => {
    startSpeech('p1', doc, doc.text.indexOf('brave'), 1)
    pauseSpeech()
    expect(getSpeechState()).toMatchObject({ status: 'paused', charOffset: doc.text.indexOf('brave') })
    resumeSpeech()
    expect(spoken.at(-1)?.text).toBe('brave new world.')
    expect(getSpeechState()?.status).toBe('playing')
  })

  it('另一条开始读时停掉前一条，旧 utterance 的结束事件不串扰', () => {
    startSpeech('p1', doc, 0, 1)
    startSpeech('p2', doc, 0, 1)
    expect(getSpeechState()?.postId).toBe('p2')
    spoken[0].onend?.()
    expect(getSpeechState()?.postId).toBe('p2')
    expect(spoken).toHaveLength(2)
  })

  it('stopSpeech 只停指定帖子；改语速从当前句按新语速重读', () => {
    startSpeech('p1', doc, 0, 1)
    stopSpeech('other')
    expect(getSpeechState()?.postId).toBe('p1')
    setSpeechRate(1.5)
    expect(spoken.at(-1)).toMatchObject({ text: 'Hello brave new world.', rate: 1.5 })
    stopSpeech('p1')
    expect(getSpeechState()).toBeNull()
  })
})
