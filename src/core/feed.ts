// 首页推荐：从书架上的书里随机抽帖子。确定性随机（同一个种子得到同一组帖子），
// 这样从帖子点进章节再返回时，首页内容不变。

import type { Post } from './types'

export interface FeedBook {
  id: string
  /** 每章的原文长度，长的章节被抽中的机会大 */
  chapterWeights: number[]
}

export interface FeedPick {
  bookId: string
  chapter: number
  postIndex: number
}

/** mulberry32：小而够用的种子随机数 */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let x = a
    x = Math.imul(x ^ (x >>> 15), x | 1)
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61)
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296
  }
}

function weighted(weights: number[], r: number): number {
  const total = weights.reduce((s, w) => s + w, 0)
  if (total <= 0) return Math.floor(r * weights.length)
  let x = r * total
  for (let i = 0; i < weights.length; i++) {
    x -= weights[i]
    if (x < 0) return i
  }
  return weights.length - 1
}

/** 值得单独推荐的帖子：不是小节标题，正文够长或带图 */
export function isFeedWorthy(post: Post, minChars = 40): boolean {
  if (post.kind === 'section') return false
  if (post.attachment?.kind === 'images') return true
  const chars = post.segments.reduce((s, seg) => s + (seg.end - seg.start), 0)
  return chars >= minChars
}

/**
 * 轮流从每本书里抽：书的顺序先打乱，再按章节长度加权选章，章内随机选一条合格的帖子。
 * 不重复；同一本书连续两次尽量不抽同一章。
 */
export function pickFeed(
  books: FeedBook[],
  getPosts: (bookId: string, chapter: number) => Post[],
  { count, seed, minChars = 40 }: { count: number; seed: number; minChars?: number },
): FeedPick[] {
  const rand = seededRandom(seed)
  const order = books.filter((b) => b.chapterWeights.length > 0)
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    ;[order[i], order[j]] = [order[j], order[i]]
  }
  const used = new Set<string>()
  const lastChapter = new Map<string, number>()
  const exhausted = new Set<string>()
  const out: FeedPick[] = []

  for (let slot = 0; out.length < count && exhausted.size < order.length; slot++) {
    const book = order[slot % order.length]
    if (exhausted.has(book.id)) continue
    let picked: FeedPick | undefined
    for (let attempt = 0; attempt < 12 && !picked; attempt++) {
      const chapter = weighted(book.chapterWeights, rand())
      if (attempt < 6 && book.chapterWeights.length > 1 && lastChapter.get(book.id) === chapter) continue
      const posts = getPosts(book.id, chapter)
      const candidates = posts.map((_, i) => i).filter((i) => isFeedWorthy(posts[i], minChars) && !used.has(`${book.id}:${chapter}:${i}`))
      if (candidates.length === 0) continue
      const postIndex = candidates[Math.floor(rand() * candidates.length)]
      picked = { bookId: book.id, chapter, postIndex }
    }
    if (!picked) {
      exhausted.add(book.id)
      continue
    }
    used.add(`${picked.bookId}:${picked.chapter}:${picked.postIndex}`)
    lastChapter.set(book.id, picked.chapter)
    out.push(picked)
  }
  return out
}
