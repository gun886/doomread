// EPUB → 中间块模型。见 spec“章节层级”“特殊块的识别”。
// 用 JSZip + htmlparser2，不依赖 DOM，可在 Web Worker 中运行。

import type { AnyNode, Element } from 'domhandler'
import { isTag, isText } from 'domhandler'
import { findAll, findOne, textContent } from 'domutils'
import { parseDocument } from 'htmlparser2'
import JSZip from 'jszip'
import { InlineBuilder, joinInline, type InlineText } from '../core/inline'
import type { Block, BookMeta, Chapter, FootnoteBlock, ParsedBook, Resource } from '../core/types'

/** 去掉 id 的块，章节划分后再编号 */
type RawBlock = Block extends infer B ? (B extends Block ? Omit<B, 'id'> : never) : never

const SEPARATOR = /^[\s*＊◇◆~～·]+$/u

/** 整段跳过的部分：封面、书名页、版权页、目录等 */
const SKIP_TYPES = new Set([
  'cover', 'titlepage', 'halftitlepage', 'copyright-page', 'imprint', 'colophon',
  'toc', 'loi', 'lot', 'index', 'landmarks', 'page-list', 'pagebreak',
])
/** 古登堡计划的版权说明 */
const SKIP_IDS = new Set(['pg-header', 'pg-footer'])
const NOTE_TYPES = new Set(['footnote', 'endnote', 'rearnote', 'note'])
const NOTES_CONTAINER_TYPES = new Set(['footnotes', 'endnotes', 'rearnotes'])
const POEM_TYPES = /(^|\s|:)(poem|verse|song)(\s|$)/

const BLOCK_TAGS = new Set([
  'p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hgroup', 'blockquote', 'ul', 'ol', 'dl', 'pre',
  'table', 'figure', 'hr', 'section', 'article', 'aside', 'header', 'footer', 'main', 'nav',
  'figcaption', 'li', 'body', 'center', 'address', 'details', 'summary', 'dt', 'dd',
])

// ---------- 小工具 ----------

const attr = (el: Element, name: string) => el.attribs[name]
const epubTypes = (el: Element) => (attr(el, 'epub:type') ?? '').split(/\s+/).filter(Boolean)
const roles = (el: Element) => (attr(el, 'role') ?? '').split(/\s+/).filter(Boolean)
const classes = (el: Element) => (attr(el, 'class') ?? '').split(/\s+/).filter(Boolean)
const localName = (name: string) => name.split(':').pop()!.toLowerCase()

/** epub:type 的值可能带前缀（z3998:poem），比较时只看冒号后的部分 */
const typeSet = (el: Element) => new Set(epubTypes(el).map(localName))

function dirname(path: string): string {
  const i = path.lastIndexOf('/')
  return i === -1 ? '' : path.slice(0, i + 1)
}

/** 把相对路径解析成 zip 内的路径，返回 [文件路径, 片段] */
export function resolveHref(base: string, href: string): [string, string] {
  const [rawPath, fragment = ''] = href.split('#')
  if (/^[a-z]+:/i.test(rawPath)) return [rawPath, fragment]
  const parts = (rawPath ? dirname(base) + decodeURIComponent(rawPath) : base).split('/')
  const out: string[] = []
  for (const p of parts) {
    if (p === '..') out.pop()
    else if (p !== '.' && p !== '') out.push(p)
  }
  return [out.join('/'), fragment]
}

function hasBlockChild(el: Element): boolean {
  return el.children.some((c) => isTag(c) && (BLOCK_TAGS.has(c.name) || c.name === 'table'))
}

function shouldSkip(el: Element): boolean {
  if (['script', 'style', 'head', 'title', 'rt', 'rp'].includes(el.name)) return true
  if (el.name === 'nav') return true
  const id = attr(el, 'id')
  if (id && SKIP_IDS.has(id)) return true
  for (const t of typeSet(el)) if (SKIP_TYPES.has(t)) return true
  if (roles(el).some((r) => r === 'doc-pagebreak' || r === 'doc-toc')) return true
  if (classes(el).some((c) => /^(pagenum|pageno|x-ebookmaker-pageno)$/.test(c))) return true
  return false
}

const isNote = (el: Element) =>
  [...typeSet(el)].some((t) => NOTE_TYPES.has(t)) || roles(el).some((r) => r === 'doc-footnote' || r === 'doc-endnote')
const isNotesContainer = (el: Element) =>
  [...typeSet(el)].some((t) => NOTES_CONTAINER_TYPES.has(t)) || roles(el).includes('doc-endnotes')
const isNoteref = (el: Element) => typeSet(el).has('noteref') || roles(el).includes('doc-noteref')
const isBacklink = (el: Element) => typeSet(el).has('backlink') || roles(el).includes('doc-backlink')
const isPoem = (el: Element) =>
  POEM_TYPES.test(epubTypes(el).join(' ')) || classes(el).some((c) => /^(poem|verse|stanza|poetry)$/i.test(c))

// ---------- 单个 XHTML 文件 ----------

interface FileResult {
  blocks: RawBlock[]
  /** `文件#id` → 文件内块序号 */
  anchors: Map<string, number>
}

function extractFile(path: string, html: string, footnotes: Record<string, FootnoteBlock>): FileResult {
  const doc = parseDocument(html, { recognizeSelfClosing: true, lowerCaseAttributeNames: false })
  const body = findOne((e) => e.name === 'body', doc.children)
  const blocks: RawBlock[] = []
  const anchors = new Map<string, number>()
  if (!body || shouldSkip(body)) return { blocks, anchors }

  const anchor = (el: Element) => {
    const id = attr(el, 'id')
    if (id && !anchors.has(`${path}#${id}`)) anchors.set(`${path}#${id}`, blocks.length)
  }

  /** 行内内容 → 文字。preserveNewlines：保留 <br> 的分行（诗歌、标题组） */
  const inline = (nodes: AnyNode[], preserveNewlines = false): InlineText => {
    const b = new InlineBuilder()
    const walk = (ns: AnyNode[]) => {
      for (const n of ns) {
        if (isText(n)) {
          b.push(n.data.replace(/\s+/g, ' '))
          continue
        }
        if (!isTag(n) || shouldSkip(n)) continue
        anchor(n)
        const wrap = (mark: Parameters<InlineBuilder['open']>[0]) => {
          const done = b.open(mark)
          walk(n.children)
          done()
        }
        switch (n.name) {
          case 'br':
            b.push('\n')
            break
          case 'em': case 'i': case 'cite': case 'dfn': case 'var':
            wrap({ type: 'italic' })
            break
          case 'strong': case 'b':
            wrap({ type: 'bold' })
            break
          case 'code': case 'kbd': case 'samp': case 'tt':
            wrap({ type: 'code' })
            break
          case 'a': {
            const href = attr(n, 'href')
            if (isBacklink(n)) break
            if (href && isNoteref(n)) {
              const [file, frag] = resolveHref(path, href)
              b.noteref(`${file}#${frag}`)
              break
            }
            if (href) {
              const [file, frag] = resolveHref(path, href)
              wrap({ type: 'link', href: frag ? `${file}#${frag}` : file })
            } else walk(n.children)
            break
          }
          case 'ruby': {
            const rt = n.children.filter((c): c is Element => isTag(c) && c.name === 'rt').map((c) => textContent(c)).join('')
            wrap({ type: 'ruby', ruby: rt })
            break
          }
          case 'img': {
            // 段首的单字母图片是首字下沉
            const alt = attr(n, 'alt') ?? ''
            if (b.length === 0 && /^[A-Za-z]$/.test(alt)) b.push(alt)
            break
          }
          default:
            walk(n.children)
        }
      }
    }
    walk(nodes)
    return b.build(preserveNewlines)
  }

  const imagesOnly = (nodes: AnyNode[]) => {
    const meaningful = nodes.filter((n) => !(isText(n) && n.data.trim() === '') && !(isTag(n) && n.name === 'br'))
    return meaningful.length > 0 && meaningful.every((n) => isTag(n) && n.name === 'img')
  }

  const pushImage = (img: Element, caption: InlineText = { text: '', marks: [] }) => {
    const src = attr(img, 'src')
    if (!src) return
    blocks.push({ type: 'image', src: resolveHref(path, src)[0], alt: attr(img, 'alt') || undefined, ...caption })
  }

  const paragraph = (nodes: AnyNode[]) => {
    if (imagesOnly(nodes)) {
      for (const n of nodes) if (isTag(n) && n.name === 'img') pushImage(n)
      return
    }
    const t = inline(nodes)
    if (!t.text) return
    if (SEPARATOR.test(t.text)) blocks.push({ type: 'separator', text: '', marks: [] })
    else blocks.push({ type: 'paragraph', ...t })
  }

  /** 在临时上下文里抽取一个容器的块，用于引用、脚注 */
  const sub = (el: Element): RawBlock[] => {
    const saved = blocks.splice(0)
    container(el)
    const inner = blocks.splice(0)
    blocks.push(...saved)
    return inner
  }

  const textParts = (bs: RawBlock[]) => bs.filter((b) => b.text).map((b) => ({ text: b.text, marks: b.marks }))

  const footnote = (el: Element) => {
    const id = attr(el, 'id')
    if (!id) return
    const noteId = `${path}#${id}`
    const t = joinInline(textParts(sub(el)), '\n')
    footnotes[noteId] = { id: `fn:${noteId}`, type: 'footnote', noteId, ...t }
  }

  const poem = (el: Element) => {
    const stanzaEls = el.children.filter((c): c is Element => isTag(c) && !shouldSkip(c))
    let stanzas: InlineText[]
    if (stanzaEls.length === 0) {
      stanzas = [inline(el.children, true)]
    } else {
      stanzas = stanzaEls.map((s) => {
        const lineEls = s.children.filter((c): c is Element => isTag(c) && BLOCK_TAGS.has(c.name))
        if (lineEls.length > 0) return joinInline(lineEls.map((l) => inline(l.children)).filter((l) => l.text), '\n')
        return inline(s.children, true)
      })
    }
    const t = joinInline(stanzas.filter((s) => s.text), '\n\n')
    if (t.text) blocks.push({ type: 'poem', ...t })
  }

  const list = (el: Element): InlineText[] => {
    const items: InlineText[] = []
    for (const li of el.children) {
      if (!isTag(li) || li.name !== 'li' || shouldSkip(li)) continue
      anchor(li)
      const own = li.children.filter((c) => !(isTag(c) && (c.name === 'ul' || c.name === 'ol')))
      const t = inline(own)
      if (t.text) items.push(t)
      for (const c of li.children) if (isTag(c) && (c.name === 'ul' || c.name === 'ol')) items.push(...list(c))
    }
    return items
  }

  const table = (el: Element) => {
    const cells = findAll((e) => e.name === 'td' || e.name === 'th', [el])
    const layout = cells.some((c) => hasBlockChild(c)) || roles(el).includes('presentation')
    if (layout) {
      for (const c of cells) container(c)
      return
    }
    const rows = findAll((e) => e.name === 'tr', [el]).map((tr) =>
      tr.children.filter((c): c is Element => isTag(c) && (c.name === 'td' || c.name === 'th')).map((c) => inline(c.children).text),
    )
    if (rows.length) blocks.push({ type: 'table', rows, text: '', marks: [] })
  }

  const block = (el: Element) => {
    anchor(el)
    if (isNotesContainer(el)) {
      for (const n of findAll((e) => !!attr(e, 'id') && (e.name === 'li' || e.name === 'aside' || isNote(e)), el.children)) footnote(n)
      return
    }
    if (isNote(el)) return footnote(el)

    const name = el.name
    if (/^h[1-6]$/.test(name)) {
      const t = inline(el.children)
      if (t.text) blocks.push({ type: 'heading', level: Number(name[1]), ...t })
      return
    }
    switch (name) {
      case 'hgroup': {
        const parts = el.children.filter((c): c is Element => isTag(c) && !shouldSkip(c))
        const t = joinInline(parts.map((p) => inline(p.children)).filter((p) => p.text), '\n')
        const h = parts.find((p) => /^h[1-6]$/.test(p.name))
        if (t.text) blocks.push({ type: 'heading', level: h ? Number(h.name[1]) : 2, ...t })
        return
      }
      case 'p':
        if (hasBlockChild(el)) return container(el)
        return paragraph(el.children)
      case 'blockquote': {
        if (isPoem(el)) return poem(el)
        const inner = sub(el)
        if (inner.length > 0 && inner.every((b) => b.type === 'paragraph')) {
          blocks.push({ type: 'blockquote', ...joinInline(textParts(inner), '\n') })
        } else blocks.push(...inner)
        return
      }
      case 'ul':
      case 'ol': {
        const t = joinInline(list(el), '\n')
        const start = attr(el, 'start')
        if (t.text) blocks.push({ type: 'list', ordered: name === 'ol', startNumber: start ? Number(start) : undefined, ...t })
        return
      }
      case 'pre':
        blocks.push({ type: 'code', text: textContent(el), marks: [] })
        return
      case 'table':
        return table(el)
      case 'figure': {
        const imgs = findAll((e) => e.name === 'img', el.children)
        const cap = findOne((e) => e.name === 'figcaption', el.children)
        const caption = cap ? inline(cap.children) : undefined
        imgs.forEach((img, i) => pushImage(img, i === imgs.length - 1 ? caption : undefined))
        if (imgs.length === 0 && caption?.text) blocks.push({ type: 'paragraph', ...caption })
        return
      }
      case 'hr':
        blocks.push({ type: 'separator', text: '', marks: [] })
        return
      default:
        if (isPoem(el)) return poem(el)
        // 古登堡式的章标题：<div class="chapter">CHAPTER I</div>
        if (classes(el).includes('chapter') && !hasBlockChild(el)) {
          const t = inline(el.children)
          if (t.text) blocks.push({ type: 'heading', level: 2, ...t })
          return
        }
        return container(el)
    }
  }

  /** 容器：块级子元素逐个处理，连续的行内内容合成一段 */
  const container = (el: Element) => {
    let buffer: AnyNode[] = []
    const flush = () => {
      if (buffer.length) paragraph(buffer)
      buffer = []
    }
    for (const c of el.children) {
      if (isTag(c)) {
        if (shouldSkip(c)) continue
        if (BLOCK_TAGS.has(c.name) || c.name === 'table') {
          flush()
          block(c)
          continue
        }
      }
      buffer.push(c)
    }
    flush()
  }

  container(body)
  return { blocks: mergeDropCaps(blocks), anchors }
}

/** 单字母图片后紧跟大写字母开头的段落：把字母并回段落（首字下沉） */
function mergeDropCaps(blocks: RawBlock[]): RawBlock[] {
  const out: RawBlock[] = []
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i]
    const next = blocks[i + 1]
    if (b.type === 'image' && !b.text && /^[A-Za-z]$/.test(b.alt ?? '') && next?.type === 'paragraph' && /^[A-Z]/.test(next.text)) {
      const letter = b.alt!
      next.text = letter + next.text
      next.marks = next.marks.map((m) => ({ ...m, start: m.start + 1, end: m.end + 1 }))
      continue
    }
    out.push(b)
  }
  return out
}

// ---------- 目录 ----------

interface TocEntry {
  file: string
  fragment: string
  label: string
  depth: number
}

function parseNav(path: string, html: string): TocEntry[] {
  const doc = parseDocument(html, { recognizeSelfClosing: true, lowerCaseAttributeNames: false })
  const navs = findAll((e) => e.name === 'nav', doc.children)
  const nav = navs.find((n) => typeSet(n).has('toc')) ?? navs[0]
  if (!nav) return []
  const out: TocEntry[] = []
  const walkOl = (ol: Element, depth: number) => {
    for (const li of ol.children) {
      if (!isTag(li) || li.name !== 'li') continue
      const a = li.children.find((c): c is Element => isTag(c) && c.name === 'a')
      if (a && attr(a, 'href')) {
        const [file, fragment] = resolveHref(path, attr(a, 'href'))
        out.push({ file, fragment, label: textContent(a).replace(/\s+/g, ' ').trim(), depth })
      }
      for (const c of li.children) if (isTag(c) && c.name === 'ol') walkOl(c, depth + 1)
    }
  }
  const ol = findOne((e) => e.name === 'ol', [nav])
  if (ol) walkOl(ol, 0)
  return out
}

function parseNcx(path: string, xml: string): TocEntry[] {
  const doc = parseDocument(xml, { xmlMode: true })
  const out: TocEntry[] = []
  const walk = (el: Element, depth: number) => {
    for (const np of el.children) {
      if (!isTag(np) || localName(np.name) !== 'navpoint') continue
      const label = findOne((e) => localName(e.name) === 'text', np.children)
      const content = findOne((e) => localName(e.name) === 'content', np.children)
      if (content && attr(content, 'src')) {
        const [file, fragment] = resolveHref(path, attr(content, 'src'))
        out.push({ file, fragment, label: label ? textContent(label).trim() : '', depth })
      }
      walk(np, depth + 1)
    }
  }
  const map = findOne((e) => localName(e.name) === 'navmap', doc.children)
  if (map) walk(map, 0)
  return out
}

// ---------- 入口 ----------

export async function parseEpub(data: ArrayBuffer | Uint8Array, bookId: string): Promise<ParsedBook> {
  const zip = await JSZip.loadAsync(data)
  const read = async (p: string) => {
    const f = zip.file(p)
    if (!f) throw new Error(`EPUB 缺少文件：${p}`)
    return f.async('string')
  }

  const container = parseDocument(await read('META-INF/container.xml'), { xmlMode: true })
  const rootfile = findOne((e) => localName(e.name) === 'rootfile', container.children)
  const opfPath = rootfile && attr(rootfile, 'full-path')
  if (!opfPath) throw new Error('EPUB 缺少 OPF 文件')
  const opf = parseDocument(await read(opfPath), { xmlMode: true })

  // 元数据
  const metadata = findOne((e) => localName(e.name) === 'metadata', opf.children)
  const dc = (name: string) =>
    metadata
      ? findAll((e) => localName(e.name) === name && (e.name.startsWith('dc:') || !e.name.includes(':')), metadata.children)
      : []
  const first = (name: string) => {
    const el = dc(name)[0]
    return el ? textContent(el).replace(/\s+/g, ' ').trim() || undefined : undefined
  }

  // 清单与阅读顺序
  const manifest = new Map<string, { href: string; type: string; properties: string }>()
  for (const item of findAll((e) => localName(e.name) === 'item', opf.children)) {
    manifest.set(attr(item, 'id'), {
      href: resolveHref(opfPath, attr(item, 'href'))[0],
      type: attr(item, 'media-type') ?? '',
      properties: attr(item, 'properties') ?? '',
    })
  }
  const spineEl = findOne((e) => localName(e.name) === 'spine', opf.children)
  const spine = spineEl
    ? spineEl.children
        .filter((c): c is Element => isTag(c) && localName(c.name) === 'itemref' && attr(c, 'linear') !== 'no')
        .map((c) => manifest.get(attr(c, 'idref')))
        .filter((m): m is NonNullable<typeof m> => !!m && /html/.test(m.type))
    : []

  // 封面
  let cover: string | undefined
  for (const m of manifest.values()) if (m.properties.split(/\s+/).includes('cover-image')) cover = m.href
  if (!cover) {
    const meta = findOne((e) => localName(e.name) === 'meta' && attr(e, 'name') === 'cover', opf.children)
    if (meta) cover = manifest.get(attr(meta, 'content'))?.href
  }

  // 目录
  let toc: TocEntry[] = []
  const navItem = [...manifest.values()].find((m) => m.properties.split(/\s+/).includes('nav'))
  if (navItem) toc = parseNav(navItem.href, await read(navItem.href))
  if (toc.length === 0 && spineEl && attr(spineEl, 'toc')) {
    const ncx = manifest.get(attr(spineEl, 'toc'))
    if (ncx) toc = parseNcx(ncx.href, await read(ncx.href))
  }

  // 逐个文件抽取块
  const footnotes: Record<string, FootnoteBlock> = {}
  const stream: RawBlock[] = []
  const anchors = new Map<string, number>()
  const fileStart = new Map<string, number>()
  const contentFiles: string[] = []
  for (const item of spine) {
    const res = extractFile(item.href, await read(item.href), footnotes)
    if (res.blocks.length === 0) continue
    fileStart.set(item.href, stream.length)
    if (res.blocks.some((b) => b.type !== 'image' && b.text)) contentFiles.push(item.href)
    for (const [k, v] of res.anchors) anchors.set(k, stream.length + v)
    stream.push(...res.blocks)
  }

  // 划分章节：目录覆盖不到一半正文文件时，每个文件一章
  const locate = (e: TocEntry) => (e.fragment ? anchors.get(`${e.file}#${e.fragment}`) : undefined) ?? fileStart.get(e.file)
  const covered = new Set(toc.map((e) => e.file).filter((f) => contentFiles.includes(f)))
  const useToc = contentFiles.length > 0 && covered.size * 2 >= contentFiles.length
  const starts = new Map<number, string | undefined>()
  if (useToc) {
    // 指向被跳过部分（如半书名页）的条目不算一层，它的子条目上提
    const stack: { depth: number; located: boolean }[] = []
    for (const e of toc) {
      while (stack.length && stack[stack.length - 1].depth >= e.depth) stack.pop()
      const at = locate(e)
      const effective = e.depth - stack.filter((s) => !s.located).length
      stack.push({ depth: e.depth, located: at !== undefined })
      if (effective !== 0 || at === undefined) continue
      if (!starts.has(at)) starts.set(at, e.label || undefined)
    }
  } else {
    for (const at of fileStart.values()) starts.set(at, undefined)
  }
  if (stream.length > 0 && !starts.has(0)) starts.set(0, undefined)
  const points = [...starts.keys()].sort((a, b) => a - b)

  const chapters: Chapter[] = []
  points.forEach((start, i) => {
    const end = points[i + 1] ?? stream.length
    const raw = stream.slice(start, end)
    if (raw.length === 0) return
    const index = chapters.length
    const blocks = raw.map((b, j) => ({ ...b, id: `${index}:${j}` }) as Block)
    const ch: Chapter = { index, blocks, label: starts.get(start) }
    if (blocks[0].type === 'heading') ch.titleBlockId = blocks[0].id
    chapters.push(ch)
  })

  const meta: BookMeta = {
    title: first('title') ?? '未命名',
    author: first('creator'),
    // 只保留日期部分：2014-05-25T00:00:00Z → 2014-05-25
    date: first('date')?.replace(/T.*$/, ''),
    description: plainText(first('description')),
    cover,
  }

  // 资源：正文图片 + 封面
  const resources: Record<string, Resource> = {}
  const typeOf = new Map([...manifest.values()].map((m) => [m.href, m.type]))
  const wanted = new Set<string>()
  for (const ch of chapters) for (const b of ch.blocks) if (b.type === 'image') wanted.add(b.src)
  if (cover) wanted.add(cover)
  for (const p of wanted) {
    const f = zip.file(p)
    if (f) resources[p] = { type: typeOf.get(p) ?? guessType(p), data: await f.async('uint8array') }
  }

  return { book: { id: bookId, meta, chapters, footnotes }, resources }
}

/** 简介可能是转义后的 HTML，去掉标签只留文字 */
function plainText(s: string | undefined): string | undefined {
  if (!s || !/<[a-z][^>]*>/i.test(s)) return s
  const doc = parseDocument(s.replace(/<\/p>\s*<p[^>]*>/gi, '</p>\n<p>'))
  return textContent(doc).replace(/[ \t]+/g, ' ').replace(/\n\s*/g, '\n').trim() || undefined
}

function guessType(p: string): string {
  const ext = p.split('.').pop()?.toLowerCase()
  return (
    { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml' }[ext ?? ''] ??
    'application/octet-stream'
  )
}
