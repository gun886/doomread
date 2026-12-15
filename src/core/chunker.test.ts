import { describe, expect, it } from 'vitest'
import { chunkChapter } from './chunker'
import { weight } from './count'
import type { Block, Chapter, Mark, Post } from './types'

// ---------- 构造测试数据 ----------

let n = 0
const id = () => `0:${n++}`
const blk = <T extends Block['type']>(type: T, text: string, extra: object = {}, marks: Mark[] = []) =>
  ({ id: id(), type, text, marks, ...extra }) as Extract<Block, { type: T }>

const title = (t: string) => blk('heading', t, { level: 1 })
const h2 = (t: string) => blk('heading', t, { level: 2 })
const p = (t: string, marks: Mark[] = []) => blk('paragraph', t, {}, marks)
const img = (caption = '') => blk('image', caption, { src: 'x.png' })

function chapter(blocks: Block[], withTitle = true): Chapter {
  return { index: 0, titleBlockId: withTitle ? blocks[0].id : undefined, blocks }
}

/** 帖子正文还原成文字，段落间用 | 分隔 */
function textOf(post: Post, ch: Chapter): string {
  const byId = new Map(ch.blocks.map((b) => [b.id, b]))
  return post.segments.map((s) => byId.get(s.blockId)!.text.slice(s.start, s.end)).join('|')
}

const run = (ch: Chapter, limit: number) => chunkChapter(ch, { limit })

// ---------- 基本装箱 ----------

describe('装箱', () => {
  it('短段贪心合并，标题不计字数并入主帖', () => {
    const ch = chapter([title('第一章'), p('一二三。'), p('四五六。'), p('七八九。')])
    const posts = run(ch, 8)
    expect(posts.map((x) => [x.kind, textOf(x, ch)])).toEqual([
      ['main', '一二三。|四五六。'],
      ['reply', '七八九。'],
    ])
    expect(posts[0].titleBlockId).toBe(ch.blocks[0].id)
    expect(posts.map((x) => `${x.index}/${x.total}`)).toEqual(['1/2', '2/2'])
  })

  it('超长段落另起一条，最后一截可与下一段合并', () => {
    const ch = chapter([title('T'), p('甲。'), p('一二三。四五六。七八。'), p('九。')])
    const posts = run(ch, 5)
    expect(posts.map((x) => textOf(x, ch))).toEqual(['甲。', '一二三。', '四五六。', '七八。|九。'])
  })

  it('章末短帖保留', () => {
    const ch = chapter([title('T'), p('一二三四五六七。'), p('八。')])
    expect(run(ch, 8).map((x) => textOf(x, ch))).toEqual(['一二三四五六七。', '八。'])
  })

  it('没有标题的章，第一条帖子是主帖', () => {
    const ch = chapter([p('前言。')], false)
    expect(run(ch, 140)[0].kind).toBe('main')
  })
})

// ---------- 截断边界 ----------

describe('截断边界', () => {
  it('小节标题生成分隔帖，前后不合并', () => {
    const ch = chapter([title('T'), p('一。'), h2('小节'), p('二。')])
    const posts = run(ch, 140)
    expect(posts.map((x) => [x.kind, textOf(x, ch)])).toEqual([
      ['main', '一。'],
      ['section', '小节'],
      ['reply', '二。'],
    ])
  })

  it('场景分隔符不占帖子，标在下一条上', () => {
    const ch = chapter([title('T'), p('一。'), blk('separator', ''), p('二。')])
    const posts = run(ch, 140)
    expect(posts.map((x) => [textOf(x, ch), x.separatorBefore])).toEqual([
      ['一。', false],
      ['二。', true],
    ])
  })

  it('引用块挂在前一条帖子上，之后另起一条', () => {
    const q = blk('blockquote', '引文。')
    const ch = chapter([title('T'), p('一。'), q, p('二。')])
    const posts = run(ch, 140)
    expect(posts).toHaveLength(2)
    expect(posts[0].attachment).toEqual({ kind: 'quote', blockId: q.id, start: 0, end: 3 })
    expect(textOf(posts[1], ch)).toBe('二。')
  })

  it('小节标题后的附件单独成帖，正文为空', () => {
    const code = blk('code', 'x = 1')
    const ch = chapter([title('T'), p('一。'), h2('S'), code])
    const last = run(ch, 140).at(-1)!
    expect(last.segments).toEqual([])
    expect(last.attachment).toEqual({ kind: 'code', blockId: code.id })
  })

  it('超长引用块拆成多条，每条一张引用卡片', () => {
    const q = blk('blockquote', '一二三。\n四五六。')
    const ch = chapter([title('T'), p('甲。'), q])
    const posts = run(ch, 4)
    expect(posts.map((x) => x.attachment)).toEqual([
      { kind: 'quote', blockId: q.id, start: 0, end: 5 },
      { kind: 'quote', blockId: q.id, start: 5, end: 9 },
    ])
  })
})

// ---------- 配图 ----------

describe('配图', () => {
  it('连续图片合成一条，最多 4 张', () => {
    const imgs = Array.from({ length: 5 }, () => img())
    const ch = chapter([title('T'), p('一。'), ...imgs])
    const posts = run(ch, 140)
    expect(posts.map((x) => x.attachment)).toEqual([
      { kind: 'images', blockIds: imgs.slice(0, 4).map((b) => b.id) },
      { kind: 'images', blockIds: [imgs[4].id] },
    ])
  })

  it('有图注的图片单独成帖，图注为正文', () => {
    const fig = img('图一 兔子洞')
    const ch = chapter([title('T'), p('一。'), fig, p('二。')])
    const posts = run(ch, 140)
    expect(posts.map((x) => textOf(x, ch))).toEqual(['一。', '图一 兔子洞', '二。'])
    expect(posts[1].attachment).toEqual({ kind: 'images', blockIds: [fig.id] })
  })
})

// ---------- 列表与诗歌 ----------

describe('列表与诗歌', () => {
  it('列表放得下时整体并入当前帖子', () => {
    const ch = chapter([title('T'), p('一。'), blk('list', '甲\n乙', { ordered: false })])
    expect(run(ch, 140).map((x) => textOf(x, ch))).toEqual(['一。|甲\n乙'])
  })

  it('列表超限时在两项之间断开', () => {
    const list = blk('list', '一二三\n四五六\n七八九', { ordered: true })
    const ch = chapter([title('T'), list])
    expect(run(ch, 6).map((x) => textOf(x, ch))).toEqual(['一二三\n四五六\n', '七八九'])
  })

  it('诗歌按诗节装箱，只在节间断开', () => {
    const poem = blk('poem', '一行\n二行\n\n三行\n四行\n\n五行')
    const ch = chapter([title('T'), p('序。'), poem, p('后。')])
    const posts = run(ch, 8)
    expect(posts.map((x) => textOf(x, ch))).toEqual(['序。', '一行\n二行\n\n三行\n四行\n\n', '五行', '后。'])
  })

  it('单个诗节超限时在行末断开', () => {
    const poem = blk('poem', '一二三\n四五六\n七八九')
    const ch = chapter([title('T'), poem])
    expect(run(ch, 6).map((x) => [x.kind, textOf(x, ch)])).toEqual([
      ['main', '一二三\n四五六\n'],
      ['reply', '七八九'],
    ])
  })
})

// ---------- 脚注 ----------

describe('脚注', () => {
  it('脚注不截断帖子，挂在含引用的帖子上', () => {
    const ref: Mark = { type: 'noteref', start: 1, end: 2, target: 'n1' }
    const ch = chapter([title('T'), p('一¹。', [ref]), p('二。')])
    const posts = run(ch, 140)
    expect(posts).toHaveLength(1)
    expect(posts[0].footnotes).toEqual(['n1'])
  })
})

// ---------- 不变量 ----------

/** 用一段真实感的混合文本做大样本检查 */
function sampleChapter(): Chapter {
  const zh =
    '我翻开历史一查，这历史没有年代，歪歪斜斜的每页上都写着“仁义道德”几个字。我横竖睡不着，仔细看了半夜，才从字缝里看出字来，满本都写着两个字是“吃人”！'
  const en =
    'Alice was beginning to get very tired of sitting by her sister on the bank, and of having nothing to do: once or twice she had peeped into the book her sister was reading, but it had no pictures or conversations in it, "and what is the use of a book," thought Alice "without pictures or conversations?"'
  const blocks: Block[] = [title('样章')]
  for (let i = 0; i < 30; i++) {
    blocks.push(p(i % 2 ? zh : en))
    if (i % 7 === 3) blocks.push(p(zh.repeat(5)))
    if (i % 9 === 4) blocks.push(blk('list', '第一项\nsecond item\n第三项', { ordered: false }))
    if (i % 11 === 5) blocks.push(h2(`小节 ${i}`))
  }
  return chapter(blocks)
}

describe('不变量', () => {
  for (const limit of [100, 140, 280, 500, 800]) {
    it(`上限 ${limit}：文字恰好覆盖一次、不超上限`, () => {
      const ch = sampleChapter()
      const posts = run(ch, limit)
      const covered = new Map<string, [number, number][]>()
      for (const post of posts) {
        if (post.kind !== 'section') {
          const total = post.segments.reduce((sum, s) => {
            const b = ch.blocks.find((x) => x.id === s.blockId)!
            return sum + weight(b.text.slice(s.start, s.end))
          }, 0)
          expect(total).toBeLessThanOrEqual(limit * 2)
        }
        for (const s of post.segments) {
          if (!covered.has(s.blockId)) covered.set(s.blockId, [])
          covered.get(s.blockId)!.push([s.start, s.end])
        }
      }
      for (const b of ch.blocks) {
        if (b.type !== 'paragraph' && b.type !== 'list') continue
        const rs = covered.get(b.id)!.sort((x, y) => x[0] - y[0])
        expect(rs[0][0]).toBe(0)
        expect(rs.at(-1)![1]).toBe(b.text.length)
        for (let i = 1; i < rs.length; i++) expect(rs[i][0]).toBe(rs[i - 1][1])
      }
    })
  }

  it('同样输入得到同样结果', () => {
    const ch = sampleChapter()
    expect(JSON.stringify(run(ch, 280))).toBe(JSON.stringify(run(ch, 280)))
  })
})
