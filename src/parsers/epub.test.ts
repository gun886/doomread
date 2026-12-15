import { readFileSync } from 'node:fs'
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { chunkChapter } from '../core/chunker'
import type { Book } from '../core/types'
import { parseEpub, resolveHref } from './epub'

// ---------- 构造最小 EPUB ----------

async function makeEpub(files: Record<string, string>, opts: { nav?: string; spine?: string[] } = {}): Promise<Uint8Array> {
  const zip = new JSZip()
  zip.file('mimetype', 'application/epub+zip')
  zip.file(
    'META-INF/container.xml',
    '<?xml version="1.0"?><container><rootfiles><rootfile full-path="OPS/content.opf"/></rootfiles></container>',
  )
  const names = opts.spine ?? Object.keys(files)
  const items = names.map((n, i) => `<item id="f${i}" href="${n}" media-type="application/xhtml+xml"/>`).join('')
  const navItem = opts.nav ? '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>' : ''
  zip.file(
    'OPS/content.opf',
    `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" xmlns:dc="http://purl.org/dc/elements/1.1/">
      <metadata><dc:title>测试书</dc:title><dc:creator>作者</dc:creator><dc:date>2020</dc:date></metadata>
      <manifest>${items}${navItem}</manifest>
      <spine>${names.map((_, i) => `<itemref idref="f${i}"/>`).join('')}</spine></package>`,
  )
  if (opts.nav) zip.file('OPS/nav.xhtml', opts.nav)
  for (const [n, body] of Object.entries(files)) {
    zip.file(`OPS/${n}`, `<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body>${body}</body></html>`)
  }
  return zip.generateAsync({ type: 'uint8array' })
}

const nav = (entries: [string, string][]) =>
  `<html xmlns:epub="http://www.idpf.org/2007/ops"><body><nav epub:type="toc"><ol>${entries
    .map(([href, label]) => `<li><a href="${href}">${label}</a></li>`)
    .join('')}</ol></nav></body></html>`

const summary = (book: Book) => book.chapters.map((c) => c.blocks.map((b) => `${b.type}:${b.text}`))

describe('resolveHref', () => {
  it('解析相对路径和片段', () => {
    expect(resolveHref('OPS/text/a.xhtml', '../images/x%20y.png')).toEqual(['OPS/images/x y.png', ''])
    expect(resolveHref('OPS/text/a.xhtml', '#n1')).toEqual(['OPS/text/a.xhtml', 'n1'])
  })
})

describe('parseEpub：结构', () => {
  it('按目录划分章节，标题组合成一个标题块', async () => {
    const data = await makeEpub(
      {
        'c1.xhtml': '<section epub:type="chapter"><hgroup><h2>I</h2><p>开端</p></hgroup><p>第一段。</p></section>',
        'c2.xhtml': '<section epub:type="chapter"><h2>II</h2><p>第二章。</p></section>',
      },
      { nav: nav([['c1.xhtml', 'I: 开端'], ['c2.xhtml', 'II']]) },
    )
    const { book } = await parseEpub(data, 'id')
    expect(book.meta).toMatchObject({ title: '测试书', author: '作者', date: '2020' })
    expect(summary(book)).toEqual([['heading:I\n开端', 'paragraph:第一段。'], ['heading:II', 'paragraph:第二章。']])
    expect(book.chapters.map((c) => [c.titleBlockId, c.label])).toEqual([
      ['0:0', 'I: 开端'],
      ['1:0', 'II'],
    ])
  })

  it('不在目录里的文件并入前一章', async () => {
    const data = await makeEpub(
      { 'a.xhtml': '<h1>一</h1><p>甲。</p>', 'b.xhtml': '<p>乙。</p>', 'c.xhtml': '<h1>二</h1><p>丙。</p>' },
      { nav: nav([['a.xhtml', '一'], ['c.xhtml', '二']]) },
    )
    const { book } = await parseEpub(data, 'id')
    expect(summary(book)).toEqual([['heading:一', 'paragraph:甲。', 'paragraph:乙。'], ['heading:二', 'paragraph:丙。']])
  })

  it('目录覆盖不到一半正文文件时，每个文件一章', async () => {
    const data = await makeEpub(
      { 'a.xhtml': '<p>前。</p>', 'b.xhtml': '<div class="chapter">CHAPTER I</div><p>甲。</p>', 'c.xhtml': '<p>乙。</p>' },
      { nav: nav([['a.xhtml', '前']]) },
    )
    const { book } = await parseEpub(data, 'id')
    expect(summary(book)).toEqual([['paragraph:前。'], ['heading:CHAPTER I', 'paragraph:甲。'], ['paragraph:乙。']])
  })

  it('跳过书名页、版权页、古登堡说明', async () => {
    const data = await makeEpub({
      'a.xhtml': '<section epub:type="titlepage"><h1>书名</h1></section><section id="pg-header"><p>Project Gutenberg</p></section><p>正文。</p>',
      'b.xhtml': '<section epub:type="copyright-page"><p>版权</p></section>',
    })
    const { book } = await parseEpub(data, 'id')
    expect(summary(book)).toEqual([['paragraph:正文。']])
  })
})

describe('parseEpub：块', () => {
  it('诗歌、引用、列表、配图、分隔符', async () => {
    const data = await makeEpub({
      'a.xhtml': `
        <blockquote epub:type="z3998:poem">
          <p><span>第一行</span>
             <br/>
             <span class="i1">第二行</span></p>
          <p><span>第三行</span></p>
        </blockquote>
        <blockquote><p>引一</p><p>引二</p></blockquote>
        <ul><li>甲<ol><li>乙</li></ol></li></ul>
        <figure><img src="../img/a.png" alt="兔子"/><figcaption>图一</figcaption></figure>
        <hr/>
        <p>* * *</p>`,
    })
    const { book } = await parseEpub(data, 'id')
    expect(summary(book)[0]).toEqual([
      'poem:第一行\n第二行\n\n第三行',
      'blockquote:引一\n引二',
      'list:甲\n乙',
      'image:图一',
      'separator:',
      'separator:',
    ])
    expect(book.chapters[0].blocks[3]).toMatchObject({ src: 'img/a.png', alt: '兔子' })
  })

  it('首字下沉图片并回正文', async () => {
    const data = await makeEpub({
      'a.xhtml': '<div class="figleft"><img alt="A" src="a.png"/></div><div class="unindent">LICE was <i>very</i> tired.</div>',
    })
    const { book } = await parseEpub(data, 'id')
    const [b] = book.chapters[0].blocks
    expect(b.text).toBe('ALICE was very tired.')
    expect(b.marks).toEqual([{ type: 'italic', start: 10, end: 14 }])
  })

  it('排版用的表格当作容器', async () => {
    const data = await makeEpub({ 'a.xhtml': '<table><tr><td><div><p>表格里的正文。</p></div></td></tr></table>' })
    const { book } = await parseEpub(data, 'id')
    expect(summary(book)).toEqual([['paragraph:表格里的正文。']])
  })

  it('脚注：noteref 挂到帖子上，脚注本身不进正文', async () => {
    const data = await makeEpub({
      'a.xhtml': '<p>正文<a href="notes.xhtml#n1" epub:type="noteref">1</a>。</p>',
      'notes.xhtml': '<section epub:type="endnotes"><ol><li id="n1"><p>注释内容。<a href="a.xhtml" epub:type="backlink">↩</a></p></li></ol></section>',
    })
    const { book } = await parseEpub(data, 'id')
    expect(summary(book)).toEqual([['paragraph:正文。']])
    expect(book.footnotes['OPS/notes.xhtml#n1'].text).toBe('注释内容。')
    expect(chunkChapter(book.chapters[0], { limit: 140 })[0].footnotes).toEqual(['OPS/notes.xhtml#n1'])
  })

  it('ruby 注音', async () => {
    const data = await makeEpub({ 'a.xhtml': '<p><ruby>汉<rt>hàn</rt></ruby>字</p>' })
    const { book } = await parseEpub(data, 'id')
    expect(book.chapters[0].blocks[0]).toMatchObject({ text: '汉字', marks: [{ type: 'ruby', ruby: 'hàn', start: 0, end: 1 }] })
  })
})

// ---------- 样书 ----------

const load = (p: string) => new Uint8Array(readFileSync(new URL(p, import.meta.url)))

describe('样书：Alice（Standard Ebooks）', async () => {
  const { book, resources } = await parseEpub(load('../../public/samples/alice.epub'), 'alice')

  it('元数据、章节、插图', () => {
    expect(book.meta.title).toBe('Alice’s Adventures in Wonderland')
    expect(book.meta.author).toBe('Lewis Carroll')
    // 献诗 + 卷首插图 + 12 章
    expect(book.chapters.map((c) => c.label)).toEqual([
      'All in the Golden Afternoon',
      'Frontispiece',
      ...book.chapters.slice(2).map((c) => c.label),
    ])
    expect(book.chapters).toHaveLength(14)
    expect(book.chapters[2].blocks[0].text).toBe('I\nDown the Rabbit-Hole')
    expect(book.chapters[0].blocks[0].type).toBe('poem')
    const images = book.chapters.flatMap((c) => c.blocks).filter((b) => b.type === 'image')
    expect(images.length).toBeGreaterThanOrEqual(40)
    for (const img of images) expect(resources[(img as { src: string }).src]?.type).toBe('image/webp')
    expect(resources[book.meta.cover!]).toBeDefined()
  })

  it('三档密度下都能切分', () => {
    for (const limit of [140, 280, 500]) for (const ch of book.chapters) chunkChapter(ch, { limit })
  })
})

describe('样书：Alice（古登堡，结构混乱）', async () => {
  const { book } = await parseEpub(load('../../fixtures/alice-gutenberg-rackham.epub'), 'g')

  it('目录无效时按文件分章，首字下沉还原，跳过古登堡说明', () => {
    const titled = book.chapters.filter((c) => c.titleBlockId)
    expect(titled.length).toBeGreaterThanOrEqual(12)
    const ch1 = book.chapters.find((c) => c.blocks[0]?.text === 'CHAPTER I')!
    expect(ch1).toBeDefined()
    expect(ch1.blocks.find((b) => b.type === 'paragraph')!.text.startsWith('Down the Rabbit-Hole')).toBe(true)
    const all = book.chapters.flatMap((c) => c.blocks).map((b) => b.text).join('\n')
    expect(all).toContain('ALICE was beginning to get very tired')
    expect(all).not.toContain('Project Gutenberg License')
  })
})

describe('parseEpub：元数据清理', () => {
  it('简介去掉 HTML 标签，日期只留日期部分', async () => {
    const { book } = await parseEpub(load('../../public/samples/alice.epub'), 'alice')
    expect(book.meta.description).not.toMatch(/<[a-z]/i)
    expect(book.meta.description).toMatch(/^Everyone’s familiar with Lewis Carroll’s/)
    expect(book.meta.date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })
})
