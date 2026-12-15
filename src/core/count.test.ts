import { describe, expect, it } from 'vitest'
import { weight } from './count'

describe('weight（半字单位）', () => {
  it('中文字记 1 字', () => {
    expect(weight('狂人日记')).toBe(8)
  })

  it('英文字符记 0.5 字', () => {
    expect(weight('Alice')).toBe(5)
  })

  it('全角标点记 1 字', () => {
    expect(weight('好。！，')).toBe(8)
  })

  it('连续空白只计一个', () => {
    expect(weight('a   b')).toBe(3)
  })

  it('换行不计', () => {
    expect(weight('一\n二')).toBe(4)
  })

  it('emoji 按一个字素计', () => {
    expect(weight('👨‍👩‍👧')).toBe(1)
  })

  it('中文语境里的引号和省略号按全角计', () => {
    expect(weight('“好……”')).toBe(2 * 5)
  })

  it('英文语境里的引号按半角计', () => {
    expect(weight('“Hi”')).toBe(4)
  })
})
