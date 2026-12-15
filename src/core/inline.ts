// 行内文字的收集与归一：拼接文本、记录格式区间、折叠空白并同步修正区间偏移。

import { isWide } from './count'
import type { Mark } from './types'

export interface InlineText {
  text: string
  marks: Mark[]
}

export class InlineBuilder {
  private raw = ''
  private marks: Mark[] = []

  get length(): number {
    return this.raw.length
  }

  push(text: string): void {
    this.raw += text
  }

  /** 开始一个格式区间，返回收尾函数 */
  open(mark: Omit<Mark, 'start' | 'end'>): () => void {
    const m: Mark = { ...mark, start: this.raw.length, end: this.raw.length }
    this.marks.push(m)
    return () => {
      m.end = this.raw.length
    }
  }

  noteref(target: string): void {
    this.marks.push({ type: 'noteref', start: this.raw.length, end: this.raw.length, target })
  }

  /**
   * 归一并输出。
   * - 连续空白折叠为一个空格；两个中日韩文字之间的换行直接去掉（源文件里的折行）
   * - preserveNewlines：含换行的空白折叠为一个换行（诗歌的分行）
   * - 去掉首尾空白
   */
  build(preserveNewlines = false): InlineText {
    const raw = this.raw
    const pos = new Array<number>(raw.length + 1)
    let out = ''
    let pending = '' // 尚未输出的空白
    let lastChar = ''
    let i = 0
    while (i < raw.length) {
      const ch = String.fromCodePoint(raw.codePointAt(i)!)
      for (let k = 0; k < ch.length; k++) pos[i + k] = out.length
      if (/\s/.test(ch)) {
        pending += ch
      } else {
        if (pending && out.length > 0) {
          if (preserveNewlines && pending.includes('\n')) out += '\n'
          else if (pending.includes('\n') && !/[ \t]/.test(pending) && isWide(lastChar) && isWide(ch)) out += ''
          else out += ' '
          for (let k = 0; k < ch.length; k++) pos[i + k] = out.length
        }
        pending = ''
        out += ch
        lastChar = ch
      }
      i += ch.length
    }
    pos[raw.length] = out.length
    const marks = this.marks
      .map((m) => ({ ...m, start: pos[m.start], end: pos[m.end] }))
      .filter((m) => m.type === 'noteref' || m.end > m.start)
    return { text: out, marks }
  }
}

/** 把多部分文字用分隔符连起来，区间偏移随之平移 */
export function joinInline(parts: InlineText[], sep: string): InlineText {
  let text = ''
  const marks: Mark[] = []
  parts.forEach((p, i) => {
    if (i > 0) text += sep
    const shift = text.length
    marks.push(...p.marks.map((m) => ({ ...m, start: m.start + shift, end: m.end + shift })))
    text += p.text
  })
  return { text, marks }
}
