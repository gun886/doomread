// 仿生阅读（Bionic Reading）：英文单词前半截标粗，眼睛抓词头读。
// 纯函数：把一段原文拆成 {text, bold} 片段，拼回去与原文逐字一致，
// 所以选词高亮/批注的偏移映射（数文字长度）不受影响。
// 规则：1-3 个字母标粗 1 个，4 个以上标粗一半（字母数向上取整）。
// 撇号不算字母（don't 按 4 个字母算，标粗 do）；连字符两侧各算一个词。
// 中文、数字、标点、URL、邮箱不动。

export interface BionicPiece {
  text: string
  bold: boolean
}

const WORD = /[A-Za-z]+(?:['’][A-Za-z]+)*/g
const KEEP = /(?:https?:\/\/|www\.)\S+|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g

function boldLength(word: string): number {
  const letters = word.replace(/['’]/g, '').length
  const target = letters <= 3 ? 1 : Math.ceil(letters / 2)
  // 换算回含撇号的字符数：数够 target 个字母为止
  let seen = 0
  for (let i = 0; i < word.length; i++) {
    if (/[A-Za-z]/.test(word[i])) seen++
    if (seen === target) return i + 1
  }
  return word.length
}

function splitPlain(text: string, out: BionicPiece[]): void {
  let last = 0
  for (const m of text.matchAll(WORD)) {
    const at = m.index ?? 0
    if (at > last) out.push({ text: text.slice(last, at), bold: false })
    const n = boldLength(m[0])
    out.push({ text: m[0].slice(0, n), bold: true })
    if (n < m[0].length) out.push({ text: m[0].slice(n), bold: false })
    last = at + m[0].length
  }
  if (last < text.length) out.push({ text: text.slice(last), bold: false })
}

const cache = new Map<string, BionicPiece[]>()
const CACHE_MAX = 500

export function splitBionic(text: string): BionicPiece[] {
  const hit = cache.get(text)
  if (hit) return hit
  const out: BionicPiece[] = []
  let last = 0
  for (const m of text.matchAll(KEEP)) {
    const at = m.index ?? 0
    if (at > last) splitPlain(text.slice(last, at), out)
    out.push({ text: m[0], bold: false })
    last = at + m[0].length
  }
  if (last < text.length) splitPlain(text.slice(last), out)
  if (out.length === 0) out.push({ text, bold: false })
  if (cache.size >= CACHE_MAX) cache.clear()
  cache.set(text, out)
  return out
}

export const hasLatin = (text: string): boolean => /[A-Za-z]/.test(text)
