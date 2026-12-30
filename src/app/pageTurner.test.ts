import { describe, expect, it } from 'vitest'
import {
  adjacentCardTarget,
  pageScrollTarget,
  pageTurnDirection,
  shouldAcceptTurn,
  swipeDirection,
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

describe('swipeDirection（模拟划屏判定）', () => {
  it('快速大上划 = 下一段，快速大下划 = 上一段', () => {
    expect(swipeDirection({ dx: 5, dy: -300, durationMs: 200 })).toBe(1)
    expect(swipeDirection({ dx: -5, dy: 300, durationMs: 200 })).toBe(-1)
  })

  it('点按不触发', () => {
    expect(swipeDirection({ dx: 2, dy: -10, durationMs: 80 })).toBeNull()
    expect(swipeDirection({ dx: 0, dy: -60, durationMs: 100 })).toBeNull()
  })

  it('慢拖/长按选词不触发', () => {
    expect(swipeDirection({ dx: 0, dy: -300, durationMs: 800 })).toBeNull()
    expect(swipeDirection({ dx: 0, dy: -300, durationMs: 2000 })).toBeNull()
  })

  it('横向划不触发', () => {
    expect(swipeDirection({ dx: -300, dy: -20, durationMs: 200 })).toBeNull()
    expect(swipeDirection({ dx: 200, dy: -300, durationMs: 200 })).toBeNull()
  })
})

describe('adjacentCardTarget（只到相邻一段）', () => {
  // 卡片开头在 0/500/1200/2000，顶栏 56，文档可滚上限 3000
  const tops = [0, 500, 1200, 2000]

  it('停在一段开头时，下一段是紧邻的下一张', () => {
    // 当前 scrollY 使锚点正落在 500 的卡片开头
    expect(adjacentCardTarget(tops, 500 - 56, 1, 56, 3000)).toBe(1200 - 56)
    expect(adjacentCardTarget(tops, 500 - 56, -1, 56, 3000)).toBe(0)
  })

  it('在一段中间时，下一段是下一张、上一段回本段开头', () => {
    expect(adjacentCardTarget(tops, 800, 1, 56, 3000)).toBe(1200 - 56)
    expect(adjacentCardTarget(tops, 800, -1, 56, 3000)).toBe(500 - 56)
  })

  it('已在最后一段不越界，已在最前回顶部', () => {
    expect(adjacentCardTarget(tops, 2000 - 56, 1, 56, 2100)).toBe(2100)
    expect(adjacentCardTarget(tops, 2500, 1, 56, 2100)).toBe(2100)
    expect(adjacentCardTarget(tops, 0, -1, 56, 3000)).toBe(0)
  })

  it('没有卡片时不钳制', () => {
    expect(adjacentCardTarget([], 0, 1, 56, 3000)).toBeNull()
  })
})
