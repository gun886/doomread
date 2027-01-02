import { describe, expect, it } from 'vitest'
import { splitBionic } from './bionic'

const bold = (s: string) => splitBionic(s).filter((p) => p.bold).map((p) => p.text)
const joined = (s: string) => splitBionic(s).map((p) => p.text).join('')

describe('splitBionic', () => {
  it('短词标粗 1 个字母', () => {
    expect(bold('I am the cat')).toEqual(['I', 'a', 't', 'c'])
  })

  it('长词标粗一半向上取整', () => {
    expect(bold('reading')).toEqual(['read']) // 7 → 4
    expect(bold('book')).toEqual(['bo']) // 4 → 2
    expect(bold('hello world')).toEqual(['hel', 'wor']) // 5 → 3
  })

  it("撇号不算字母：don't 按 4 个字母标粗 do", () => {
    expect(bold("don't stop")).toEqual(['do', 'st'])
    expect(joined("don't")).toBe("don't")
  })

  it('连字符两侧各算一个词', () => {
    expect(bold('well-known')).toEqual(['we', 'kno'])
    expect(joined('well-known')).toBe('well-known')
  })

  it('纯中文段落不变', () => {
    const s = '局外人第一章，今天妈妈死了。'
    expect(bold(s)).toEqual([])
    expect(joined(s)).toBe(s)
  })

  it('中英混排只标粗英文', () => {
    expect(bold('他说 hello 然后走了')).toEqual(['hel'])
  })

  it('数字和标点不动', () => {
    expect(bold('in 2026, ok!')).toEqual(['i', 'o'])
    expect(joined('in 2026, ok!')).toBe('in 2026, ok!')
  })

  it('URL 和邮箱不动', () => {
    const s = 'see https://example.com/reading or mail a.b@example.com now'
    expect(bold(s)).toEqual(['s', 'o', 'ma', 'n'])
    expect(joined(s)).toBe(s)
  })

  it('拼回去与原文逐字一致（偏移映射不变量）', () => {
    const samples = [
      'It was a bright cold day in April, and the clocks were striking thirteen.',
      "  leading and  trailing  spaces\nnew\tline  ",
      '《局外人》The Stranger（1942）by Albert Camus',
      '',
      'a',
    ]
    for (const s of samples) expect(joined(s)).toBe(s)
  })
})
