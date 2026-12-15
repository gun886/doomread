// 字数计算。见 spec“字数计算”。
// 内部以“半字”为单位，避免浮点：中日韩文字及全角标点记 2，其余记 1。

const segmenter = new Intl.Segmenter('und', { granularity: 'grapheme' })

/** 中日韩文字、全角标点 */
const WIDE =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Bopomofo}　-〿！-｠￠-￦]/u

/** 中英文共用的标点：紧挨中日韩文字时按全角计 */
const AMBIGUOUS = new Set(['“', '”', '‘', '’', '…', '—', '·'])

const WHITESPACE = /^\s+$/u

export interface Grapheme {
  /** 在原字符串中的 UTF-16 偏移 */
  index: number
  text: string
  /** 半字单位的权重 */
  w: number
}

export function isWide(g: string): boolean {
  return WIDE.test(g)
}

/** 拆成字素簇并计算各自权重。换行不计；连续空白只计第一个。 */
export function graphemes(text: string): Grapheme[] {
  const out: Grapheme[] = []
  for (const { segment, index } of segmenter.segment(text)) {
    out.push({ index, text: segment, w: 0 })
  }
  for (let i = 0; i < out.length; i++) {
    const g = out[i]
    if (g.text.includes('\n')) {
      g.w = 0
    } else if (WHITESPACE.test(g.text)) {
      const prev = out[i - 1]
      g.w = prev && WHITESPACE.test(prev.text) ? 0 : 1
    } else if (isWide(g.text)) {
      g.w = 2
    } else if (AMBIGUOUS.has(g.text)) {
      // 跳过相邻的同类标点（如“……”），看两侧最近的字
      let l = i - 1
      while (l >= 0 && AMBIGUOUS.has(out[l].text)) l--
      let r = i + 1
      while (r < out.length && AMBIGUOUS.has(out[r].text)) r++
      const near = [out[l]?.text, out[r]?.text]
      g.w = near.some((t) => t !== undefined && isWide(t)) ? 2 : 1
    } else {
      g.w = 1
    }
  }
  return out
}

/** 文本权重（半字单位） */
export function weight(text: string): number {
  let sum = 0
  for (const g of graphemes(text)) sum += g.w
  return sum
}

/** 把每帖上限（字）换成半字单位 */
export function limitToHalf(limit: number): number {
  return limit * 2
}
