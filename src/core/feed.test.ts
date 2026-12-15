import { describe, expect, it } from 'vitest'
import { isFeedWorthy, pickFeed, seededRandom, type FeedBook } from './feed'
import type { Post } from './types'

function post(chapter: number, index: number, chars: number, kind: Post['kind'] = 'reply'): Post {
  return {
    chapter,
    kind,
    segments: chars ? [{ blockId: `${chapter}:${index}`, start: 0, end: chars }] : [],
    footnotes: [],
    continues: false,
    separatorBefore: false,
    index: index + 1,
    total: 10,
  }
}

// 书 a 三章、书 b 两章，每章 10 条；每章第 0 条是小节标题，第 1 条太短
const posts = (chapter: number) => Array.from({ length: 10 }, (_, i) => (i === 0 ? post(chapter, i, 10, 'section') : post(chapter, i, i === 1 ? 5 : 100)))
const books: FeedBook[] = [
  { id: 'a', chapterWeights: [100, 100, 100] },
  { id: 'b', chapterWeights: [100, 100] },
]
const get = (_: string, ch: number) => posts(ch)

describe('seededRandom', () => {
  it('同一个种子得到同一串数', () => {
    const a = seededRandom(42)
    const b = seededRandom(42)
    expect([a(), a(), a()]).toEqual([b(), b(), b()])
    expect(seededRandom(1)()).not.toBe(seededRandom(2)())
  })
})

describe('isFeedWorthy', () => {
  it('排除小节标题和太短的帖子，带图的保留', () => {
    expect(isFeedWorthy(post(0, 0, 100, 'section'))).toBe(false)
    expect(isFeedWorthy(post(0, 1, 5))).toBe(false)
    expect(isFeedWorthy(post(0, 2, 100))).toBe(true)
    expect(isFeedWorthy({ ...post(0, 3, 0), attachment: { kind: 'images', blockIds: ['x'] } })).toBe(true)
  })
})

describe('pickFeed', () => {
  it('确定性：同一个种子得到同一组帖子，换种子会变', () => {
    const a = pickFeed(books, get, { count: 10, seed: 7 })
    expect(pickFeed(books, get, { count: 10, seed: 7 })).toEqual(a)
    expect(pickFeed(books, get, { count: 10, seed: 8 })).not.toEqual(a)
  })

  it('轮流从每本书里抽，不重复，只抽合格的帖子', () => {
    const picks = pickFeed(books, get, { count: 10, seed: 3 })
    expect(picks).toHaveLength(10)
    for (let i = 1; i < picks.length; i++) expect(picks[i].bookId).not.toBe(picks[i - 1].bookId)
    const keys = picks.map((p) => `${p.bookId}:${p.chapter}:${p.postIndex}`)
    expect(new Set(keys).size).toBe(keys.length)
    expect(picks.every((p) => p.postIndex >= 2)).toBe(true)
  })

  it('帖子不够时抽完为止，不会死循环', () => {
    const small: FeedBook[] = [{ id: 'a', chapterWeights: [1] }]
    const few = () => [post(0, 0, 100), post(0, 1, 100), post(0, 2, 3)]
    const picks = pickFeed(small, few, { count: 30, seed: 1 })
    expect(picks.map((p) => p.postIndex).sort()).toEqual([0, 1])
  })

  it('没有书时返回空', () => {
    expect(pickFeed([], get, { count: 5, seed: 1 })).toEqual([])
  })
})
