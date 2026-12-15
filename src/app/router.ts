// 极简 hash 路由：#/ 首页推荐；#/following 关注列表；#/book/:id 主页；#/book/:id/ch/:n 章节详情；…/at/:pos 定位到全书位置

import { useEffect, useState } from 'react'

export type Route =
  | { page: 'home' }
  | { page: 'following' }
  | { page: 'profile'; bookId: string }
  | { page: 'chapter'; bookId: string; chapter: number; at?: number }

export function parseHash(hash: string): Route {
  if (/^#\/following\/?$/.test(hash)) return { page: 'following' }
  const m = /^#\/book\/([^/]+)(?:\/ch\/(\d+)(?:\/at\/(\d+))?)?/.exec(hash)
  if (!m) return { page: 'home' }
  if (m[2] !== undefined) return { page: 'chapter', bookId: m[1], chapter: Number(m[2]), at: m[3] !== undefined ? Number(m[3]) : undefined }
  return { page: 'profile', bookId: m[1] }
}

export const href = {
  home: () => '#/',
  following: () => '#/following',
  profile: (bookId: string) => `#/book/${bookId}`,
  chapter: (bookId: string, chapter: number, at?: number) => `#/book/${bookId}/ch/${chapter}${at !== undefined ? `/at/${at}` : ''}`,
}

// ---------- 历史记录 ----------
// 给每条历史记录编号：能判断“返回”是否还留在应用里，也能在返回时恢复滚动位置。

const idx = (): number => (history.state as { idx?: number } | null)?.idx ?? 0
let last = idx()
if (history.state?.idx === undefined) history.replaceState({ ...history.state, idx: 0 }, '')
const scrolls = new Map<number, number>()
history.scrollRestoration = 'manual'

/** 返回上一页；没有应用内的上一页时（直接打开的链接）去 fallback */
export function goBack(fallback: string) {
  if (idx() > 0) history.back()
  else location.hash = fallback
}

/** 章节页自己定位，不恢复滚动 */
const restorable = (r: Route) => r.page !== 'chapter'

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseHash(location.hash))
  useEffect(() => {
    const onScroll = () => scrolls.set(idx(), window.scrollY)
    const on = () => {
      // 新打开的页面没有编号，接着上一个编号往下记
      if (history.state?.idx === undefined) {
        history.replaceState({ ...history.state, idx: last + 1 }, '')
        // 之前“前进”方向的记录已被浏览器丢弃，它们的滚动位置也作废
        for (const k of scrolls.keys()) if (k >= last + 1) scrolls.delete(k)
      }
      last = idx()
      const next = parseHash(location.hash)
      setRoute(next)
      const y = scrolls.get(last)
      if (y !== undefined && restorable(next)) {
        // 等新页面渲染出来再滚
        requestAnimationFrame(() => requestAnimationFrame(() => window.scrollTo(0, y)))
      } else window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', on)
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      window.removeEventListener('hashchange', on)
      window.removeEventListener('scroll', onScroll)
    }
  }, [])
  return route
}
