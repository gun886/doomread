// Markdown → 中间块模型。见 spec“章节层级”“特殊块的识别”。

import type { Heading, List, Paragraph, PhrasingContent, Root, RootContent } from 'mdast'
import type {} from 'mdast-util-directive'
import remarkDirective from 'remark-directive'
import remarkFrontmatter from 'remark-frontmatter'
import remarkGfm from 'remark-gfm'
import remarkParse from 'remark-parse'
import { unified } from 'unified'
import { parse as parseYaml } from 'yaml'
import { InlineBuilder, joinInline, type InlineText } from '../core/inline'
import type { Block, Book, BookMeta, Chapter, FootnoteBlock } from '../core/types'

/** 只由这些符号和空白组成的段落视为场景分隔符 */
const SEPARATOR = /^[\s*＊◇◆~～·]+$/u

export function parseMarkdown(source: string, bookId: string, fileName = ''): Book {
  const tree = unified().use(remarkParse).use(remarkFrontmatter, ['yaml']).use(remarkGfm).use(remarkDirective).parse(source) as Root

  const front = readFrontmatter(tree)
  const { chapterLevel, titleHeading } = detectLevels(tree)

  const chapters: Chapter[] = []
  const footnotes: Record<string, FootnoteBlock> = {}
  let cur: Chapter | null = null

  const chapter = (): Chapter => {
    if (!cur) {
      cur = { index: chapters.length, blocks: [] }
      chapters.push(cur)
    }
    return cur
  }
  const add = (make: (id: string) => Block | null) => {
    const ch = chapter()
    const b = make(`${ch.index}:${ch.blocks.length}`)
    if (b) ch.blocks.push(b)
  }

  const visit = (node: RootContent) => {
    switch (node.type) {
      case 'heading': {
        if (node === titleHeading) return
        if (node.depth < chapterLevel) return
        const t = inlineOf(node.children)
        if (node.depth === chapterLevel) {
          cur = { index: chapters.length, blocks: [] }
          chapters.push(cur)
          const id = `${cur.index}:0`
          cur.titleBlockId = id
          cur.blocks.push({ id, type: 'heading', level: node.depth, ...t })
        } else {
          add((id) => ({ id, type: 'heading', level: node.depth, ...t }))
        }
        return
      }
      case 'paragraph': {
        if (isImageParagraph(node)) {
          for (const img of node.children) {
            if (img.type !== 'image') continue
            add((id) => ({
              id,
              type: 'image',
              src: img.url,
              alt: img.alt ?? undefined,
              ...plain(img.title ?? ''),
            }))
          }
          return
        }
        const t = inlineOf(node.children)
        if (t.text.length === 0) return
        if (SEPARATOR.test(t.text)) {
          add((id) => ({ id, type: 'separator', text: '', marks: [] }))
          return
        }
        add((id) => ({ id, type: 'paragraph', ...t }))
        return
      }
      case 'thematicBreak':
        add((id) => ({ id, type: 'separator', text: '', marks: [] }))
        return
      case 'blockquote': {
        const t = joinInline(paragraphsIn(node).map((p) => inlineOf(p.children)), '\n')
        add((id) => ({ id, type: 'blockquote', ...t }))
        return
      }
      case 'list': {
        const t = joinInline(listItems(node), '\n')
        add((id) => ({ id, type: 'list', ordered: !!node.ordered, startNumber: node.start ?? undefined, ...t }))
        return
      }
      case 'code':
        add((id) => ({ id, type: 'code', lang: node.lang ?? undefined, text: node.value, marks: [] }))
        return
      case 'table': {
        const rows = node.children.map((row) => row.children.map((cell) => inlineOf(cell.children).text))
        add((id) => ({ id, type: 'table', rows, text: '', marks: [] }))
        return
      }
      case 'containerDirective': {
        if (node.name === 'poem') {
          const stanzas = paragraphsIn(node).map((p) => inlineOf(p.children, true))
          const t = joinInline(stanzas, '\n\n')
          add((id) => ({ id, type: 'poem', ...t }))
        } else {
          node.children.forEach(visit)
        }
        return
      }
      case 'footnoteDefinition': {
        const t = joinInline(paragraphsIn(node).map((p) => inlineOf(p.children)), '\n')
        footnotes[node.identifier] = { id: `fn:${node.identifier}`, type: 'footnote', noteId: node.identifier, ...t }
        return
      }
      default:
        // yaml、html、definition 等不进入正文
        return
    }
  }

  tree.children.forEach(visit)

  const meta: BookMeta = {
    title: front.title ?? (titleHeading ? inlineOf(titleHeading.children).text : ''),
    author: front.author,
    date: front.date,
    description: front.description,
    cover: front.cover,
  }
  if (!meta.title) meta.title = fileName.replace(/\.(md|markdown)$/i, '') || '未命名'

  return { id: bookId, meta, chapters: chapters.filter((c) => c.blocks.length > 0), footnotes }
}

// ---------- 辅助 ----------

function readFrontmatter(tree: Root): Partial<Record<keyof BookMeta, string>> {
  const node = tree.children.find((n) => n.type === 'yaml')
  if (!node || node.type !== 'yaml') return {}
  try {
    const data = parseYaml(node.value) as Record<string, unknown>
    const out: Partial<Record<keyof BookMeta, string>> = {}
    for (const key of ['title', 'author', 'date', 'description', 'cover'] as const) {
      if (data?.[key] != null) out[key] = String(data[key])
    }
    return out
  } catch {
    return {}
  }
}

/**
 * 全文只有一个最高级标题且还有更低级的标题时，它是书名，下一级是章；否则最高级是章。
 */
function detectLevels(tree: Root): { chapterLevel: number; titleHeading?: Heading } {
  const headings = tree.children.filter((n): n is Heading => n.type === 'heading')
  if (headings.length === 0) return { chapterLevel: 1 }
  const top = Math.min(...headings.map((h) => h.depth))
  const tops = headings.filter((h) => h.depth === top)
  const deeper = headings.filter((h) => h.depth > top)
  if (tops.length === 1 && deeper.length > 0) {
    return { chapterLevel: Math.min(...deeper.map((h) => h.depth)), titleHeading: tops[0] }
  }
  return { chapterLevel: top }
}

function isImageParagraph(p: Paragraph): boolean {
  const meaningful = p.children.filter((c) => !(c.type === 'text' && c.value.trim() === '') && c.type !== 'break')
  return meaningful.length > 0 && meaningful.every((c) => c.type === 'image')
}

function plain(text: string): InlineText {
  const b = new InlineBuilder()
  b.push(text)
  return b.build()
}

function inlineOf(nodes: PhrasingContent[], preserveNewlines = false): InlineText {
  const b = new InlineBuilder()
  const walk = (ns: PhrasingContent[]) => {
    for (const n of ns) {
      switch (n.type) {
        case 'text':
          b.push(n.value)
          break
        case 'break':
          b.push('\n')
          break
        case 'emphasis': {
          const done = b.open({ type: 'italic' })
          walk(n.children)
          done()
          break
        }
        case 'strong': {
          const done = b.open({ type: 'bold' })
          walk(n.children)
          done()
          break
        }
        case 'link': {
          const done = b.open({ type: 'link', href: n.url })
          walk(n.children)
          done()
          break
        }
        case 'inlineCode': {
          const done = b.open({ type: 'code' })
          b.push(n.value)
          done()
          break
        }
        case 'footnoteReference':
          b.noteref(n.identifier)
          break
        default:
          if ('children' in n && Array.isArray(n.children)) walk(n.children as PhrasingContent[])
      }
    }
  }
  walk(nodes)
  return b.build(preserveNewlines)
}

/** 收集容器内的所有段落（含嵌套） */
function paragraphsIn(node: { children: RootContent[] }): Paragraph[] {
  const out: Paragraph[] = []
  for (const c of node.children) {
    if (c.type === 'paragraph') out.push(c)
    else if ('children' in c && Array.isArray(c.children) && c.type !== 'heading' && c.type !== 'table') {
      out.push(...paragraphsIn(c as { children: RootContent[] }))
    }
  }
  return out
}

/** 列表项展平：每项一行，嵌套列表的项依次跟在后面 */
function listItems(list: List): InlineText[] {
  const out: InlineText[] = []
  for (const item of list.children) {
    const paras = item.children.filter((c): c is Paragraph => c.type === 'paragraph')
    out.push(joinInline(paras.map((p) => inlineOf(p.children)), ' '))
    for (const c of item.children) if (c.type === 'list') out.push(...listItems(c))
  }
  return out
}
