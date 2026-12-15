// 断句、断分句、硬切，以及把文本范围切成不超过上限的若干段。
// 见 spec“帖子单位与切分规则”“断句规则”。所有范围都是 [start, end) 的 UTF-16 偏移，
// 相邻范围首尾相接，没有空隙：句末的空白归前一句。

import { graphemes, isWide, weight } from './count'

export interface Range {
  start: number
  end: number
}

export interface Piece extends Range {
  /** 这一段在句子中间被硬切断，下一段接着这句 */
  hard: boolean
}

const SENTENCE_END = new Set(['。', '！', '？', '!', '?', '.', '．'])
const CLAUSE_END = new Set(['，', ',', '；', ';'])
const CLOSERS = new Set(['」', '』', '”', '’', '）', ')', '"', "'", '》', '〉', '】', '］', ']'])
const LATIN_END = new Set(['.', '!', '?'])

/** 句点不算句末的英文缩写（小写、不含末尾句点） */
const ABBREVIATIONS = new Set([
  'mr', 'mrs', 'ms', 'dr', 'st', 'jr', 'sr', 'prof', 'rev', 'gen', 'col', 'capt', 'lt',
  'mt', 'vs', 'etc', 'e.g', 'i.e', 'cf', 'no', 'vol', 'ch', 'fig', 'p', 'pp', 'co', 'inc', 'ltd',
])

const isSpace = (c: string | undefined) => c !== undefined && /\s/.test(c)
const isDigit = (c: string | undefined) => c !== undefined && c >= '0' && c <= '9'

/** 句点前的词是否为缩写或单个大写字母（人名缩写） */
function isAbbreviation(text: string, dot: number): boolean {
  const m = /([A-Za-z][A-Za-z.]*)$/.exec(text.slice(Math.max(0, dot - 12), dot))
  if (!m) return false
  const word = m[1]
  if (/^[A-Z]$/.test(word)) return true
  return ABBREVIATIONS.has(word.toLowerCase())
}

/** 吞掉收尾引号/括号和其后的空白，返回新的位置 */
function consumeTail(text: string, j: number, end: number): number {
  while (j < end && CLOSERS.has(text[j])) j++
  while (j < end && isSpace(text[j])) j++
  return j
}

/** 断句。返回覆盖 [start, end) 的连续范围。 */
export function splitSentences(text: string, start = 0, end = text.length): Range[] {
  const out: Range[] = []
  let from = start
  let i = start
  while (i < end) {
    const c = text[i]
    if (!SENTENCE_END.has(c)) {
      i++
      continue
    }
    if (c === '.') {
      // 省略号 ... 不算句末
      if (text[i + 1] === '.') {
        while (i < end && text[i] === '.') i++
        continue
      }
      // 小数 3.14
      if (isDigit(text[i - 1]) && isDigit(text[i + 1])) {
        i++
        continue
      }
      if (isAbbreviation(text, i)) {
        i++
        continue
      }
      // 后面紧跟字母或数字（网址、U.S）
      const next = text[i + 1]
      if (i + 1 < end && !isSpace(next) && !CLOSERS.has(next) && !SENTENCE_END.has(next)) {
        i++
        continue
      }
    }
    // 连续的句末标点（？！、?!）一起算
    let j = i
    while (j < end && SENTENCE_END.has(text[j])) j++
    const after = consumeTail(text, j, end)
    // 英文句末后接小写字母（"Oh!" said Alice），不断开
    if (LATIN_END.has(c) && after < end && /\p{Ll}/u.test(text[after])) {
      i = after
      continue
    }
    out.push({ start: from, end: after })
    from = after
    i = after
  }
  if (from < end) out.push({ start: from, end })
  return out
}

/** 在逗号、分号处断开。返回覆盖 [start, end) 的连续范围。 */
export function splitClauses(text: string, start = 0, end = text.length): Range[] {
  const out: Range[] = []
  let from = start
  for (let i = start; i < end; i++) {
    const c = text[i]
    if (!CLAUSE_END.has(c)) continue
    if (c === ',' && isDigit(text[i - 1]) && isDigit(text[i + 1])) continue // 1,000
    const after = consumeTail(text, i + 1, end)
    out.push({ start: from, end: after })
    from = after
    i = after - 1
  }
  if (from < end) out.push({ start: from, end })
  return out
}

/** 硬切：按字素簇累计权重，英文优先在空格处断开 */
export function hardSplit(text: string, start: number, end: number, limit: number): Piece[] {
  const gs = graphemes(text.slice(start, end)).map((g) => ({ ...g, index: g.index + start }))
  const out: Piece[] = []
  let pieceStart = start
  let acc = 0
  let lastSpace = -1 // 最近一个空白之后的位置
  for (let k = 0; k < gs.length; k++) {
    const g = gs[k]
    if (acc + g.w > limit && g.index > pieceStart) {
      let cut = g.index
      const prevChar = text[g.index - 1]
      const inLatin = !isSpace(g.text) && !isWide(g.text) && prevChar !== undefined && !isWide(prevChar)
      if (inLatin && lastSpace > pieceStart) cut = lastSpace
      out.push({ start: pieceStart, end: cut, hard: true })
      pieceStart = cut
      lastSpace = -1
      acc = weight(text.slice(pieceStart, g.index))
    }
    acc += g.w
    if (isSpace(g.text)) lastSpace = g.index + g.text.length
  }
  if (pieceStart < end) out.push({ start: pieceStart, end, hard: false })
  return fitPieces(text, out, limit)
}

/** 保险：切片后重新计算的权重可能因边界上下文略有出入，超了就往回退一个字素 */
function fitPieces(text: string, pieces: Piece[], limit: number): Piece[] {
  const out: Piece[] = []
  const queue = [...pieces]
  while (queue.length) {
    const p = queue.shift()!
    if (weight(text.slice(p.start, p.end)) <= limit) {
      out.push(p)
      continue
    }
    const gs = graphemes(text.slice(p.start, p.end))
    const back = p.start + gs[gs.length - 1].index
    out.push({ start: p.start, end: back, hard: true })
    queue.unshift({ start: back, end: p.end, hard: p.hard })
  }
  return out
}

type Level = 'sentence' | 'clause' | 'hard'

/**
 * 把 [start, end) 切成每段不超过 limit（半字）的若干段。
 * 先按句子贪心装箱；单句超限再按分句；仍超限才硬切。
 */
export function splitRange(
  text: string,
  start: number,
  end: number,
  limit: number,
  level: Level = 'sentence',
): Piece[] {
  if (weight(text.slice(start, end)) <= limit) return [{ start, end, hard: false }]
  if (level === 'hard') return hardSplit(text, start, end, limit)
  const parts = level === 'sentence' ? splitSentences(text, start, end) : splitClauses(text, start, end)
  const nextLevel: Level = level === 'sentence' ? 'clause' : 'hard'
  return packRanges(text, parts, limit, (r) => splitRange(text, r.start, r.end, limit, nextLevel))
}

/**
 * 贪心装箱：把连续的单元装成不超过 limit 的段。
 * 单个单元超限时用 split 再切，切出的最后一段（非硬切）可以继续和后面的单元合并。
 */
export function packRanges(
  text: string,
  units: Range[],
  limit: number,
  split: (r: Range) => Piece[],
): Piece[] {
  const out: Piece[] = []
  let cur: Piece | null = null
  for (const u of units) {
    if (weight(text.slice(u.start, u.end)) > limit) {
      if (cur) out.push(cur)
      const sub = split(u)
      const last = sub.pop()!
      out.push(...sub)
      cur = last
      continue
    }
    if (cur && !cur.hard && weight(text.slice(cur.start, u.end)) <= limit) {
      cur = { start: cur.start, end: u.end, hard: false }
    } else {
      if (cur) out.push(cur)
      cur = { start: u.start, end: u.end, hard: false }
    }
  }
  if (cur) out.push(cur)
  return out
}

/** 按分隔符把文本切成单元，分隔符归前一个单元 */
export function splitBy(text: string, sep: string): Range[] {
  const out: Range[] = []
  let from = 0
  let i = text.indexOf(sep)
  while (i !== -1) {
    out.push({ start: from, end: i + sep.length })
    from = i + sep.length
    i = text.indexOf(sep, from)
  }
  if (from < text.length) out.push({ start: from, end: text.length })
  return out
}
