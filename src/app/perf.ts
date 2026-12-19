// 低性能/墨水屏设备检测：文石等墨水屏刷新慢，毛玻璃模糊和大阴影在滚动时
// 每帧重绘特别卡。检测到就给 <html> 加 low-perf 类，CSS 里关掉这些效果。

interface PerfHints {
  userAgent?: string
  hardwareConcurrency?: number
  deviceMemory?: number
}

const EINK_UA = /boox|onyx|likebook|inkbook|e-?ink|kindle|kobo|remarkable|supernote/i

export function isLowPerf(hints: PerfHints = navigator as PerfHints): boolean {
  if (hints.userAgent && EINK_UA.test(hints.userAgent)) return true
  if (typeof hints.deviceMemory === 'number' && hints.deviceMemory <= 2) return true
  if (typeof hints.hardwareConcurrency === 'number' && hints.hardwareConcurrency <= 2) return true
  try {
    if (typeof matchMedia === 'function' && matchMedia('(monochrome)').matches) return true
  } catch {
    // 忽略
  }
  return false
}

let cached: boolean | null = null

/** 检测结果缓存一份：帖子列表里每条都要问，不能每条重测 */
export function lowPerfDevice(): boolean {
  if (cached === null) {
    try {
      cached = isLowPerf()
    } catch {
      cached = false
    }
  }
  return cached
}

export function markLowPerf(): void {
  try {
    if (lowPerfDevice()) document.documentElement.classList.add('low-perf')
  } catch {
    // 忽略
  }
}
