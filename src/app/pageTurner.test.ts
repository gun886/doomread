import { describe, expect, it } from 'vitest'
import {
  pageScrollTarget,
  pageTurnDirection,
  shouldAcceptTurn,
} from './pageTurner'

describe('pageTurnDirection', () => {
  it('翻页器常见按键：PageDown/方向键/空格下一页，PageUp/上左上一页', () => {
    for (const key of ['PageDown', 'ArrowDown', 'ArrowRight', ' ', 'Spacebar']) {
      expect(pageTurnDirection({ key })).toBe(1)
    }
    for (const key of ['PageUp', 'ArrowUp', 'ArrowLeft']) {
      expect(pageTurnDirection({ key })).toBe(-1)
    }
    expect(pageTurnDirection({ key: ' ', shiftKey: true })).toBe(-1)
  })

  it('无关按键不翻页', () => {
    for (const key of ['Enter', 'a', 'n', 'Home', 'End', 'Tab']) {
      expect(pageTurnDirection({ key })).toBeNull()
    }
  })

  it('输入中、弹窗打开、带修饰键时不翻页', () => {
    expect(pageTurnDirection({ key: 'ArrowDown', editable: true })).toBeNull()
    expect(pageTurnDirection({ key: 'PageDown', modalOpen: true })).toBeNull()
    expect(pageTurnDirection({ key: 'ArrowDown', ctrlKey: true })).toBeNull()
    expect(pageTurnDirection({ key: 'ArrowDown', metaKey: true })).toBeNull()
    expect(pageTurnDirection({ key: 'ArrowDown', altKey: true })).toBeNull()
    expect(pageTurnDirection({ key: 'ArrowDown', shiftKey: true })).toBeNull()
  })

  it('焦点在按钮上时空格归按钮，方向键仍翻页', () => {
    expect(pageTurnDirection({ key: ' ', activatable: true })).toBeNull()
    expect(pageTurnDirection({ key: 'ArrowDown', activatable: true })).toBe(1)
  })
})

describe('pageScrollTarget', () => {
  it('滚 90% 视口高', () => {
    expect(pageScrollTarget(0, 1000, 10000, 1)).toBe(900)
    expect(pageScrollTarget(1800, 1000, 10000, -1)).toBe(900)
  })

  it('夹在文档范围内，不越界', () => {
    expect(pageScrollTarget(0, 1000, 10000, -1)).toBe(0)
    expect(pageScrollTarget(8900, 1000, 10000, 1)).toBe(9000)
    expect(pageScrollTarget(0, 1000, 800, 1)).toBe(0)
  })
})

describe('shouldAcceptTurn', () => {
  it('主动连按 120ms 节流，自动连发 450ms 节流', () => {
    expect(shouldAcceptTurn(1000, 1100, false)).toBe(false)
    expect(shouldAcceptTurn(1000, 1120, false)).toBe(true)
    expect(shouldAcceptTurn(1000, 1300, true)).toBe(false)
    expect(shouldAcceptTurn(1000, 1450, true)).toBe(true)
  })
})
