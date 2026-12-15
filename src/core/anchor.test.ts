import { describe, expect, it } from 'vitest'
import { indexBook, makeQuote, postIndexAt, postRange, reanchor, toAnchor, toPos, type UserRecord } from './anchor'
import { chunkChapter } from './chunker'
import type { Book } from './types'

const para = (id: string, text: string) => ({ id, type: 'paragraph' as const, text, marks: [] })

function book(texts: string[][]): Book {
  return {
    id: 'b',
    meta: { title: 'T' },
    footnotes: {},
    chapters: texts.map((ps, c) => ({ index: c, blocks: ps.map((t, i) => para(`${c}:${i}`, t)) })),
  }
}

describe('位置换算', () => {
  const b = book([['甲乙丙。', '丁戊。'], ['己庚辛。']])
  const idx = indexBook(b)

  it('锚点 ↔ 全书位置', () => {
    expect(toPos(idx, { blockId: '0:1', offset: 1 })).toBe(5)
    expect(toAnchor(idx, 5)).toEqual({ blockId: '0:1', offset: 1 })
  })

  it('块交界处：起点归后一块，终点归前一块', () => {
    expect(toAnchor(idx, 4, 'start')).toEqual({ blockId: '0:1', offset: 0 })
    expect(toAnchor(idx, 4, 'end')).toEqual({ blockId: '0:0', offset: 4 })
  })

  it('原文片段带前后文', () => {
    expect(makeQuote(idx, 4, 7)).toEqual({ exact: '丁戊。', prefix: '甲乙丙。', suffix: '己庚辛。' })
  })
})

describe('重新定位', () => {
  const rec = (start: [string, number], end: [string, number], exact: string, prefix = '', suffix = ''): UserRecord => ({
    id: 'r',
    bookId: 'b',
    type: 'highlight',
    start: { blockId: start[0], offset: start[1] },
    end: { blockId: end[0], offset: end[1] },
    quote: { exact, prefix, suffix },
    createdAt: 0,
    updatedAt: 0,
  })

  it('文字一致时不变', () => {
    const idx = indexBook(book([['甲乙丙。']]))
    const r = rec(['0:0', 1], ['0:0', 3], '乙丙')
    expect(reanchor(idx, r)).toBe(r)
  })

  it('块编号变了（前面多出一段），按原文片段找回', () => {
    const idx = indexBook(book([['新增的一段。', '甲乙丙。']]))
    const r = reanchor(idx, rec(['0:0', 1], ['0:0', 3], '乙丙', '甲', '。'))
    expect(r.lost).toBe(false)
    expect(r.start).toEqual({ blockId: '0:1', offset: 1 })
    expect(r.end).toEqual({ blockId: '0:1', offset: 3 })
  })

  it('多处相同文字时按前后文挑选', () => {
    const idx = indexBook(book([['好好。', '他说好好。']]))
    const r = reanchor(idx, rec(['9:9', 0], ['9:9', 2], '好好', '他说', '。'))
    expect(r.start).toEqual({ blockId: '0:1', offset: 2 })
  })

  it('找不到时标记失联', () => {
    const idx = indexBook(book([['甲乙丙。']]))
    expect(reanchor(idx, rec(['0:0', 0], ['0:0', 2], '不存在')).lost).toBe(true)
  })
})

describe('帖子与原文范围', () => {
  const b = book([['一二三。四五六。', '七八九。']])
  const idx = indexBook(b)
  const posts = chunkChapter(b.chapters[0], { limit: 4 })

  it('帖子范围与按位置找帖子', () => {
    expect(posts.map((p) => postRange(p, idx))).toEqual([
      [0, 4],
      [4, 8],
      [8, 12],
    ])
    expect(postIndexAt(posts, idx, 5)).toBe(1)
    expect(postIndexAt(posts, idx, 11)).toBe(2)
  })

  it('换密度后回到同一句话', () => {
    const pos = postRange(posts[2], idx)![0]
    const wide = chunkChapter(b.chapters[0], { limit: 140 })
    expect(postIndexAt(wide, idx, pos)).toBe(0)
  })
})
