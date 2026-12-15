import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { chunkChapter } from '../core/chunker'
import { InlineBuilder } from '../core/inline'
import { parseMarkdown } from './markdown'

describe('InlineBuilder 归一', () => {
  it('折叠空白，修正区间偏移', () => {
    const b = new InlineBuilder()
    b.push('  a   ')
    const done = b.open({ type: 'italic' })
    b.push('bc')
    done()
    b.push('  d ')
    expect(b.build()).toEqual({ text: 'a bc d', marks: [{ type: 'italic', start: 2, end: 4 }] })
  })

  it('中文之间的折行去掉，不加空格', () => {
    const b = new InlineBuilder()
    b.push('今天晚上，\n很好的月光。')
    expect(b.build().text).toBe('今天晚上，很好的月光。')
  })
})

describe('parseMarkdown', () => {
  it('单个 H1 是书名，H2 是章，标题前的内容是前言', () => {
    const book = parseMarkdown('# 书名\n\n序言。\n\n## 第一章\n\n正文。\n\n### 小节\n\n再一段。', 'id')
    expect(book.meta.title).toBe('书名')
    expect(book.chapters.map((c) => [c.titleBlockId, c.blocks.map((b) => `${b.type}:${b.text}`)])).toEqual([
      [undefined, ['paragraph:序言。']],
      ['1:0', ['heading:第一章', 'paragraph:正文。', 'heading:小节', 'paragraph:再一段。']],
    ])
  })

  it('多个 H1 时 H1 是章', () => {
    const book = parseMarkdown('# 一\n\n甲。\n\n# 二\n\n乙。', 'id', 'notes.md')
    expect(book.chapters).toHaveLength(2)
    expect(book.meta.title).toBe('notes')
  })

  it('frontmatter 提供元数据', () => {
    const book = parseMarkdown('---\ntitle: T\nauthor: A\ndate: 1918-04\n---\n\n正文。', 'id')
    expect(book.meta).toMatchObject({ title: 'T', author: 'A', date: '1918-04' })
  })

  it('行内格式、脚注、分隔符、图片', () => {
    const md = [
      '# 章',
      '',
      '这是*斜体*和**粗体**。[^n]',
      '',
      '* * *',
      '',
      '![兔子](rabbit.png "图一 兔子")',
      '',
      '[^n]: 脚注内容。',
    ].join('\n')
    const book = parseMarkdown(md, 'id')
    const [ch] = book.chapters
    expect(ch.blocks.map((b) => b.type)).toEqual(['heading', 'paragraph', 'separator', 'image'])
    expect(ch.blocks[1].text).toBe('这是斜体和粗体。')
    expect(ch.blocks[1].marks).toEqual([
      { type: 'italic', start: 2, end: 4 },
      { type: 'bold', start: 5, end: 7 },
      { type: 'noteref', start: 8, end: 8, target: 'n' },
    ])
    expect(ch.blocks[3]).toMatchObject({ src: 'rabbit.png', alt: '兔子', text: '图一 兔子' })
    expect(book.footnotes.n.text).toBe('脚注内容。')
    // 句末的脚注引用挂在帖子上
    expect(chunkChapter(ch, { limit: 140 })[0].footnotes).toEqual(['n'])
  })

  it(':::poem 保留分行和诗节', () => {
    const book = parseMarkdown(':::poem\n第一行\n第二行\n\n第三行\n:::', 'id')
    expect(book.chapters[0].blocks[0]).toMatchObject({ type: 'poem', text: '第一行\n第二行\n\n第三行' })
  })

  it('列表、引用、代码、表格', () => {
    const md = '- 甲\n- 乙\n  1. 丙\n\n> 引一\n>\n> 引二\n\n```js\nx = 1\n```\n\n| a | b |\n|---|---|\n| 1 | 2 |'
    const blocks = parseMarkdown(md, 'id').chapters[0].blocks
    expect(blocks.map((b) => [b.type, b.text])).toEqual([
      ['list', '甲\n乙\n丙'],
      ['blockquote', '引一\n引二'],
      ['code', 'x = 1'],
      ['table', ''],
    ])
    expect(blocks[3]).toMatchObject({ rows: [['a', 'b'], ['1', '2']] })
  })
})

describe('样书：狂人日记', () => {
  const src = readFileSync(new URL('../../public/samples/kuangren-riji.md', import.meta.url), 'utf8')
  const book = parseMarkdown(src, 'sample')

  it('元数据与章节结构', () => {
    expect(book.meta).toMatchObject({ title: '狂人日记', author: '鲁迅' })
    // 前言（文言小序）+ 十三节
    expect(book.chapters).toHaveLength(14)
    expect(book.chapters[0].titleBlockId).toBeUndefined()
    expect(book.chapters[13].blocks.at(-1)!.text).toBe('（一九一八年四月。）')
  })

  it('三档密度下都能切分，原文逐字保留', () => {
    for (const limit of [140, 280, 500]) {
      for (const ch of book.chapters) {
        const posts = chunkChapter(ch, { limit })
        const byId = new Map(ch.blocks.map((b) => [b.id, b]))
        const rebuilt = posts
          .flatMap((p) => p.segments)
          .filter((s) => byId.get(s.blockId)!.type === 'paragraph')
          .map((s) => byId.get(s.blockId)!.text.slice(s.start, s.end))
          .join('')
        const original = ch.blocks.filter((b) => b.type === 'paragraph').map((b) => b.text).join('')
        expect(rebuilt).toBe(original)
      }
    }
  })
})
