// 极简 hash 路由：#/ 关注列表；#/book/:id 主页；#/book/:id/ch/:n 章节详情；…/at/:pos 定位到全书位置

import { useEffect, useState } from 'react'

export type Route =
  | { page: 'following' }
  | { page: 'profile'; bookId: string }
  | { page: 'chapter'; bookId: string; chapter: number; at?: number }

export function parseHash(hash: string): Route {
  const m = /^#\/book\/([^/]+)(?:\/ch\/(\d+)(?:\/at\/(\d+))?)?/.exec(hash)
  if (!m) return { page: 'following' }
  if (m[2] !== undefined) return { page: 'chapter', bookId: m[1], chapter: Number(m[2]), at: m[3] !== undefined ? Number(m[3]) : undefined }
  return { page: 'profile', bookId: m[1] }
}

export const href = {
  following: () => '#/',
  profile: (bookId: string) => `#/book/${bookId}`,
  chapter: (bookId: string, chapter: number, at?: number) => `#/book/${bookId}/ch/${chapter}${at !== undefined ? `/at/${at}` : ''}`,
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseHash(location.hash))
  useEffect(() => {
    const on = () => {
      setRoute(parseHash(location.hash))
      window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  return route
}
