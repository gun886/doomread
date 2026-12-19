import { describe, expect, it } from 'vitest'
import { isLowPerf } from './perf'

describe('isLowPerf', () => {
  it('文石/墨水屏 UA 判定低性能', () => {
    expect(isLowPerf({ userAgent: 'Mozilla/5.0 (Linux; Android 11; BOOX NoteAir) Chrome/120' })).toBe(true)
    expect(isLowPerf({ userAgent: 'Mozilla/5.0 (Linux; Android 11; Onyx) ' })).toBe(true)
  })

  it('普通手机不判定', () => {
    expect(isLowPerf({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)', hardwareConcurrency: 6 })).toBe(false)
  })

  it('低内存/低核心判定', () => {
    expect(isLowPerf({ userAgent: 'x', deviceMemory: 2 })).toBe(true)
    expect(isLowPerf({ userAgent: 'x', hardwareConcurrency: 2 })).toBe(true)
    expect(isLowPerf({ userAgent: 'x', deviceMemory: 8, hardwareConcurrency: 8 })).toBe(false)
  })
})
