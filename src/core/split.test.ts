import { describe, expect, it } from 'vitest'
import { weight } from './count'
import { hardSplit, splitClauses, splitRange, splitSentences } from './split'

const texts = (s: string, rs: { start: number; end: number }[]) => rs.map((r) => s.slice(r.start, r.end))

describe('splitSentences', () => {
  it('中文句末标点', () => {
    const s = '今天晚上，很好的月光。我不见他，已是三十多年！今天见了？'
    expect(texts(s, splitSentences(s))).toEqual(['今天晚上，很好的月光。', '我不见他，已是三十多年！', '今天见了？'])
  })

  it('收尾引号归前一句', () => {
    const s = '他说：“我知道了。”她没回答。'
    expect(texts(s, splitSentences(s))).toEqual(['他说：“我知道了。”', '她没回答。'])
  })

  it('连续句末标点一起算', () => {
    const s = '真的吗？！不会吧。'
    expect(texts(s, splitSentences(s))).toEqual(['真的吗？！', '不会吧。'])
  })

  it('省略号和破折号不算句末', () => {
    const s = '我想……也许——不。'
    expect(texts(s, splitSentences(s))).toEqual(['我想……也许——不。'])
  })

  it('英文句末的空白归前一句', () => {
    const s = 'Alice was tired. She sat down.'
    expect(texts(s, splitSentences(s))).toEqual(['Alice was tired. ', 'She sat down.'])
  })

  it('缩写、人名缩写、小数、网址不断开', () => {
    const s = 'Mr. Smith met J. K. Dodo at 3.14 on example.com today. Then left.'
    expect(texts(s, splitSentences(s))).toEqual(['Mr. Smith met J. K. Dodo at 3.14 on example.com today. ', 'Then left.'])
  })

  it('英文省略号不算句末', () => {
    const s = 'Well... I never. Fine.'
    expect(texts(s, splitSentences(s))).toEqual(['Well... I never. ', 'Fine.'])
  })

  it('引号内句末后接小写字母不断开', () => {
    const s = '"Oh!" said Alice. "Stop!" The Queen shouted.'
    expect(texts(s, splitSentences(s))).toEqual(['"Oh!" said Alice. ', '"Stop!" ', 'The Queen shouted.'])
  })

  it('范围首尾相接，覆盖全文', () => {
    const s = '一。二！三？ four. five'
    const rs = splitSentences(s)
    expect(rs[0].start).toBe(0)
    expect(rs.at(-1)!.end).toBe(s.length)
    for (let i = 1; i < rs.length; i++) expect(rs[i].start).toBe(rs[i - 1].end)
  })
})

describe('splitClauses', () => {
  it('在逗号、分号处断开，数字中的逗号不断', () => {
    const s = '甲，乙；丙, 1,000 dollars; done'
    expect(texts(s, splitClauses(s))).toEqual(['甲，', '乙；', '丙, ', '1,000 dollars; ', 'done'])
  })
})

describe('hardSplit', () => {
  it('中文按字切，每段不超过上限', () => {
    const s = '一二三四五六七八九十'
    const ps = hardSplit(s, 0, s.length, 8)
    expect(texts(s, ps)).toEqual(['一二三四', '五六七八', '九十'])
    expect(ps.map((p) => p.hard)).toEqual([true, true, false])
  })

  it('英文在空格处切，不切开单词', () => {
    const s = 'alpha beta gamma delta'
    const ps = hardSplit(s, 0, s.length, 12)
    expect(texts(s, ps)).toEqual(['alpha beta ', 'gamma delta'])
  })
})

describe('splitRange', () => {
  it('先按句子装箱', () => {
    const s = '一二三。四五六。七八九。'
    // 上限 8 字 = 16 半字，两句 8 字刚好装下
    expect(texts(s, splitRange(s, 0, s.length, 16))).toEqual(['一二三。四五六。', '七八九。'])
  })

  it('单句超限时按逗号切', () => {
    const s = '一二三，四五六，七八九。'
    expect(texts(s, splitRange(s, 0, s.length, 10))).toEqual(['一二三，', '四五六，', '七八九。'])
  })

  it('每段都不超过上限，且拼回原文', () => {
    const s = '这是一个非常非常长而且完全没有任何标点符号的句子它会一直写下去直到超过上限为止'.repeat(3) + '。'
    const ps = splitRange(s, 0, s.length, 20)
    for (const p of ps) expect(weight(s.slice(p.start, p.end))).toBeLessThanOrEqual(20)
    expect(texts(s, ps).join('')).toBe(s)
  })
})
