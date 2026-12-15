// 把一章的块装成帖子。见 spec“帖子单位与切分规则”“层级映射”“非正文元素映射”。
// 纯函数：同样的块和上限，永远得到同样的帖子。

import { limitToHalf, weight } from './count'
import { packRanges, splitBy, splitRange, type Piece, type Range } from './split'
import type { Attachment, Block, Chapter, Post, TextSegment } from './types'

/** 一条帖子最多几张配图（与皮肤无关，取各平台共同的上限） */
export const MAX_IMAGES_PER_POST = 4

export interface ChunkOptions {
  /** 每帖上限，单位“字”（中文 1，其他 0.5） */
  limit: number
}

export function chunkChapter(chapter: Chapter, { limit }: ChunkOptions): Post[] {
  const max = limitToHalf(limit)
  const posts: Post[] = []
  const blockById = new Map(chapter.blocks.map((b) => [b.id, b]))

  /** 正在接收文字的帖子 */
  let open: Post | null = null
  let openWeight = 0
  let pendingSeparator = false
  /** 上一个块是无图注图片时，它所在的帖子 */
  let imagePost: Post | null = null

  const newPost = (kind: Post['kind']): Post => {
    const p: Post = {
      chapter: chapter.index,
      kind,
      segments: [],
      footnotes: [],
      continues: false,
      separatorBefore: pendingSeparator,
      index: 0,
      total: 0,
    }
    pendingSeparator = false
    posts.push(p)
    return p
  }

  const close = () => {
    open = null
    openWeight = 0
  }

  /** 另起一条；但只有章标题的主帖还空着时，用它承接第一个切分单元 */
  const startPost = (): Post => {
    const cur = open as Post | null
    if (cur && cur.kind === 'main' && cur.segments.length === 0 && !cur.attachment) {
      close()
      return cur
    }
    close()
    return newPost('reply')
  }

  const seg = (blockId: string, r: Range): TextSegment => ({ blockId, start: r.start, end: r.end })
  const w = (text: string, r: Range) => weight(text.slice(r.start, r.end))

  /** 放入可与前后合并的文字（段落、列表）。规则 1–3。 */
  const placeText = (block: Block, pieces: Piece[]) => {
    if (pieces.length === 1) {
      const pw = w(block.text, pieces[0])
      if (open && openWeight + pw <= max) {
        open.segments.push(seg(block.id, pieces[0]))
        openWeight += pw
        return
      }
      close()
      open = newPost('reply')
      open.segments.push(seg(block.id, pieces[0]))
      openWeight = pw
      return
    }
    // 超长：另起一条，最后一截继续参与装箱
    pieces.forEach((piece, i) => {
      const p = i === 0 ? startPost() : newPost('reply')
      p.segments.push(seg(block.id, piece))
      p.continues = piece.hard
      if (i === pieces.length - 1 && !piece.hard) {
        open = p
        openWeight = w(block.text, piece)
      }
    })
  }

  /** 放入附件：挂在正在接收文字的帖子上，否则单独成帖。附件之后另起一条。 */
  const placeAttachment = (att: Attachment): Post => {
    const p = open ?? newPost('reply')
    p.attachment = att
    close()
    return p
  }

  /** 把多部分的块（列表、诗节、引用）切成段：整体放得下就不拆，否则按单元装箱 */
  const piecesByUnits = (text: string, units: Range[], inner?: (r: Range) => Range[]): Piece[] => {
    if (weight(text) <= max) return [{ start: 0, end: text.length, hard: false }]
    return packRanges(text, units, max, (u) =>
      inner ? packRanges(text, inner(u), max, (l) => splitRange(text, l.start, l.end, max)) : splitRange(text, u.start, u.end, max),
    )
  }

  for (const block of chapter.blocks) {
    const wasImage: Post | null = imagePost
    imagePost = null

    switch (block.type) {
      case 'heading': {
        close()
        if (block.id === chapter.titleBlockId) {
          const p = newPost('main')
          p.titleBlockId = block.id
          open = p // 标题不计字数，第一段正文并入主帖
          openWeight = 0
        } else {
          const p = newPost('section')
          p.segments.push(seg(block.id, { start: 0, end: block.text.length }))
        }
        break
      }

      case 'separator':
        close()
        pendingSeparator = true
        break

      case 'paragraph':
        if (block.text.length > 0) placeText(block, splitRange(block.text, 0, block.text.length, max))
        break

      case 'list':
        placeText(block, piecesByUnits(block.text, splitBy(block.text, '\n')))
        break

      case 'poem': {
        const stanzas = splitBy(block.text, '\n\n')
        const lines = (r: Range) =>
          splitBy(block.text.slice(r.start, r.end), '\n').map((l) => ({ start: l.start + r.start, end: l.end + r.start }))
        piecesByUnits(block.text, stanzas, lines).forEach((piece, i) => {
          const p = i === 0 ? startPost() : newPost('reply')
          p.segments.push(seg(block.id, piece))
          p.continues = piece.hard
        })
        close()
        break
      }

      case 'blockquote': {
        const pieces = piecesByUnits(block.text, splitBy(block.text, '\n'))
        pieces.forEach((piece, i) => {
          const att: Attachment = { kind: 'quote', blockId: block.id, start: piece.start, end: piece.end }
          if (i === 0) placeAttachment(att)
          else newPost('reply').attachment = att
        })
        close()
        break
      }

      case 'table':
        placeAttachment({ kind: 'table', blockId: block.id })
        break

      case 'code':
        placeAttachment({ kind: 'code', blockId: block.id })
        break

      case 'image': {
        if (block.text.length > 0) {
          // 有图注：单独成帖，图注为正文
          const p = startPost()
          p.segments.push(seg(block.id, { start: 0, end: block.text.length }))
          p.attachment = { kind: 'images', blockIds: [block.id] }
          break
        }
        const prev = wasImage?.attachment
        if (wasImage && prev?.kind === 'images' && prev.blockIds.length < MAX_IMAGES_PER_POST) {
          prev.blockIds.push(block.id)
          imagePost = wasImage
        } else {
          imagePost = placeAttachment({ kind: 'images', blockIds: [block.id] })
        }
        break
      }

      case 'footnote':
        // 脚注不进入正文流，由 noteref 挂到帖子上
        break
    }
  }

  // 没有标题的章：第一条帖子当主帖
  if (posts.length > 0 && !posts.some((x) => x.kind === 'main')) {
    const first = posts[0]
    if (first.kind === 'section') {
      first.titleBlockId = first.segments[0].blockId
      first.segments = []
    }
    first.kind = 'main'
  }

  posts.forEach((p, i) => {
    p.index = i + 1
    p.total = posts.length
    p.footnotes = collectFootnotes(p, blockById)
  })
  return posts
}

function collectFootnotes(post: Post, blockById: Map<string, Block>): string[] {
  const ranges: TextSegment[] = [...post.segments]
  if (post.attachment?.kind === 'quote') ranges.push(post.attachment)
  const ids: string[] = []
  for (const r of ranges) {
    const block = blockById.get(r.blockId)
    if (!block) continue
    for (const m of block.marks) {
      // 位于块末尾的脚注引用（如句号后的 [^1]）归最后一段
      const inside = m.start >= r.start && (m.start < r.end || (m.start === r.end && r.end === block.text.length))
      if (m.type === 'noteref' && m.target && inside && !ids.includes(m.target)) {
        ids.push(m.target)
      }
    }
  }
  return ids
}
