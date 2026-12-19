import { describe, expect, it } from 'vitest'
import { clampFontSize, FONT_SIZE_PRESETS } from './settings'

describe('clampFontSize', () => {
  it('档位原样保留', () => {
    for (const v of FONT_SIZE_PRESETS) expect(clampFontSize(v)).toBe(v)
  })

  it('越界和坏值收回安全范围', () => {
    expect(clampFontSize(100)).toBe(24)
    expect(clampFontSize(5)).toBe(13)
    expect(clampFontSize(undefined)).toBe(15)
    expect(clampFontSize('big')).toBe(15)
    expect(clampFontSize(16.6)).toBe(17)
  })
})
