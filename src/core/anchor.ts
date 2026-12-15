// 原文锚点与用户数据。见 spec“用户数据与锚定”。
// 锚点 = 块 ID + 块内字符偏移；运行时换算成“全书位置”（所有块纯文本首尾相接后的偏移）来比较和求交。

import type { Book, Post } from './types'

export interface Anchor {
  blockId: string
  offset: number
}

/** 原文片段：选中的文字加前后各 30 字，用于重新定位 */
export interface TextQuote {
  exact: string
  prefix: string
  suffix: string
}

export type RecordType = 'highlight' | 'note' | 'bookmark'

export interface UserRecord {
  id: string
  bookId: string
  type: RecordType
  start: Anchor
  end: Anchor
  quote: TextQuote
  note?: string
  createdAt: number
  updatedAt: number
  /** 重新定位失败 */
  lost?: boolean
}

export interface ReadingProgress {
  bookId: string
  anchor: Anchor
  quote: TextQuote
  updatedAt: number
}

export const QUOTE_CONTEXT = 30

// ---------- 全书索引 ----------

export interface BookIndex {
  /** 所有块的纯文本首尾相接 */
  text: string
  /** 块 ID → 全书起始位置 */
  blockStart: Map<string, number>
  /** 按位置排序的块，用于由位置反查块 */
  order: { id: string; start: number; length: number }[]
  total: number
}

export function indexBook(book: Book): BookIndex {
  const blockStart = new Map<string, number>()
  const order: BookIndex['order'] = []
  const parts: string[] = []
  let pos = 0
  for (const ch of book.chapters) {
    for (const b of ch.blocks) {
      blockStart.set(b.id, pos)
      order.push({ id: b.id, start: pos, length: b.text.length })
      parts.push(b.text)
      pos += b.text.length
    }
  }
  return { text: parts.join(''), blockStart, order, total: pos }
}

/** 锚点 → 全书位置；块不存在时返回 undefined */
export function toPos(index: BookIndex, a: Anchor): number | undefined {
  const s = index.blockStart.get(a.blockId)
  return s === undefined ? undefined : s + a.offset
}

/**
 * 全书位置 → 锚点。位置落在两块交界处时：作为起点归后一块（bias=start），作为终点归前一块（bias=end）。
 * 空文本的块（分隔符、无图注图片）不会被选中。
 */
export function toAnchor(index: BookIndex, pos: number, bias: 'start' | 'end' = 'start'): Anchor {
  const blocks = index.order.filter((b) => b.length > 0)
  if (blocks.length === 0) return { blockId: index.order[0]?.id ?? '', offset: 0 }
  let lo = 0
  let hi = blocks.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (blocks[mid].start <= pos) lo = mid
    else hi = mid - 1
  }
  let b = blocks[lo]
  if (bias === 'end' && pos === b.start && lo > 0) b = blocks[lo - 1]
  if (bias === 'start' && pos >= b.start + b.length && lo < blocks.length - 1) b = blocks[lo + 1]
  return { blockId: b.id, offset: Math.max(0, Math.min(b.length, pos - b.start)) }
}

export function makeQuote(index: BookIndex, start: number, end: number): TextQuote {
  return {
    exact: index.text.slice(start, end),
    prefix: index.text.slice(Math.max(0, start - QUOTE_CONTEXT), start),
    suffix: index.text.slice(end, end + QUOTE_CONTEXT),
  }
}

export function recordRange(index: BookIndex, r: Pick<UserRecord, 'start' | 'end'>): [number, number] | undefined {
  const s = toPos(index, r.start)
  const e = toPos(index, r.end)
  return s === undefined || e === undefined ? undefined : [s, e]
}

// ---------- 重新定位 ----------

/**
 * 校验锚点处的文字是否仍与原文片段一致；不一致时（解析器升级、重新 OCR），
 * 在全书中搜索原文片段，按前后文吻合程度挑最合适的一处。找不到则标记失联。
 */
export function reanchor<T extends Pick<UserRecord, 'start' | 'end' | 'quote'> & { lost?: boolean }>(index: BookIndex, r: T): T {
  const range = recordRange(index, r)
  if (range && index.text.slice(range[0], range[1]) === r.quote.exact) return r.lost ? { ...r, lost: false } : r

  const { exact, prefix, suffix } = r.quote
  if (!exact) return { ...r, lost: true }
  let best = -1
  let bestScore = -1
  for (let i = index.text.indexOf(exact); i !== -1; i = index.text.indexOf(exact, i + 1)) {
    const score = commonSuffix(index.text.slice(Math.max(0, i - prefix.length), i), prefix) + commonPrefix(index.text.slice(i + exact.length, i + exact.length + suffix.length), suffix)
    if (score > bestScore) {
      best = i
      bestScore = score
    }
  }
  if (best === -1) return { ...r, lost: true }
  return { ...r, start: toAnchor(index, best, 'start'), end: toAnchor(index, best + exact.length, 'end'), lost: false }
}

function commonPrefix(a: string, b: string): number {
  let n = 0
  while (n < a.length && n < b.length && a[n] === b[n]) n++
  return n
}

function commonSuffix(a: string, b: string): number {
  let n = 0
  while (n < a.length && n < b.length && a[a.length - 1 - n] === b[b.length - 1 - n]) n++
  return n
}

// ---------- 帖子与原文范围 ----------

/** 帖子覆盖的原文范围（全书位置）；没有文字的帖子（纯配图）返回 undefined */
export function postRange(post: Post, index: BookIndex): [number, number] | undefined {
  const ranges: [number, number][] = []
  for (const s of post.segments) {
    const b = index.blockStart.get(s.blockId)
    if (b !== undefined) ranges.push([b + s.start, b + s.end])
  }
  if (post.attachment?.kind === 'quote') {
    const b = index.blockStart.get(post.attachment.blockId)
    if (b !== undefined) ranges.push([b + post.attachment.start, b + post.attachment.end])
  }
  if (ranges.length === 0) return undefined
  return [Math.min(...ranges.map((r) => r[0])), Math.max(...ranges.map((r) => r[1]))]
}

/** 包含某个位置的帖子序号；位置落在纯配图帖等空隙里时，取它之前最近的一条 */
export function postIndexAt(posts: Post[], index: BookIndex, pos: number): number {
  let last = 0
  for (let i = 0; i < posts.length; i++) {
    const r = postRange(posts[i], index)
    if (!r) continue
    if (pos < r[0]) return last
    if (pos < r[1]) return i
    last = i
  }
  return last
}

export const overlaps = (a: [number, number], b: [number, number]) => a[0] < b[1] && b[0] < a[1]

/** 帖子开头在全书中的位置（0–1），用于时间戳 */
export function postProgress(post: Post, index: BookIndex): number {
  const r = postRange(post, index)
  let start = r?.[0]
  if (start === undefined) {
    const id = post.titleBlockId ?? (post.attachment?.kind === 'images' ? post.attachment.blockIds[0] : undefined)
    start = id ? index.blockStart.get(id) : undefined
  }
  if (start === undefined || index.total === 0) return 0
  return Math.min(1, start / index.total)
}

/** 块 ID 里的章节序号 */
export const chapterOf = (blockId: string) => Number(blockId.split(':')[0])
