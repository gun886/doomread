import { describe, expect, it } from 'vitest'
import { offsetFromTextNodes } from './caretOffset'
import { extractWord } from './lookup'

// 极简假 DOM：只实现 offsetFromTextNodes 用到的 parentNode/childNodes/
// textContent/compareDocumentPosition。文档顺序用区间 [start, end) 表示。
interface Fake {
  textContent: string | null
  parentNode: Fake | null
  childNodes: Fake[]
  start: number
  end: number
  compareDocumentPosition: (other: Fake) => number
}

function fake(text: string | null, children: Fake[] = []): Fake {
  const node: Fake = {
    textContent: text,
    parentNode: null,
    childNodes: children,
    start: 0,
    end: 0,
    compareDocumentPosition(other) {
      if (other === node) return 0
      if (other.start >= node.start && other.end <= node.end) return 4 | 16 // FOLLOWING|CONTAINED_BY
      if (other.end <= node.start) return 2 // PRECEDING
      return 4 // FOLLOWING
    },
  }
  for (const c of children) c.parentNode = node
  return node
}

function assignOrder(root: Fake) {
  let n = 0
  const walk = (node: Fake) => {
    node.start = n++
    for (const c of node.childNodes) walk(c)
    node.end = n++
  }
  walk(root)
}

// 仿生拆分后的片段：<span data-o=10><b>hel</b>lo <b>wor</b>ld</span>
// 原文 "hello world"，base=10
function bionicSegment() {
  const hel = fake('hel')
  const lo = fake('lo ')
  const wor = fake('wor')
  const ld = fake('ld')
  const b1 = fake(null, [hel])
  const b2 = fake(null, [wor])
  const span = fake(null, [b1, lo, b2, ld])
  assignOrder(span)
  const textNodes = [hel, lo, wor, ld] as unknown as Node[]
  return { hel, lo, wor, ld, b1, b2, span, textNodes }
}

describe('offsetFromTextNodes（仿生嵌套 <b> 下的点词偏移）', () => {
  it('光标在 <b>hel</b> 之后（元素节点 offset=1）应为 3，不是片段末尾', () => {
    const { b1, textNodes } = bionicSegment()
    expect(offsetFromTextNodes(textNodes, b1 as unknown as Node, 1)).toBe(3)
  })

  it('光标在 <b>wor</b> 之前（元素节点 offset=0）应为 6', () => {
    const { b2, textNodes } = bionicSegment()
    expect(offsetFromTextNodes(textNodes, b2 as unknown as Node, 0)).toBe(6)
  })

  it('光标在 <b>wor</b> 之后应为 9', () => {
    const { b2, textNodes } = bionicSegment()
    expect(offsetFromTextNodes(textNodes, b2 as unknown as Node, 1)).toBe(9)
  })

  it('光标落在片段 span 本身的子节点边界', () => {
    const { span, textNodes } = bionicSegment()
    expect(offsetFromTextNodes(textNodes, span as unknown as Node, 0)).toBe(0)
    expect(offsetFromTextNodes(textNodes, span as unknown as Node, 1)).toBe(3)
    expect(offsetFromTextNodes(textNodes, span as unknown as Node, 4)).toBe(11)
  })

  it('光标在文字节点内照常数', () => {
    const { lo, ld, textNodes } = bionicSegment()
    expect(offsetFromTextNodes(textNodes, lo as unknown as Node, 1)).toBe(4)
    expect(offsetFromTextNodes(textNodes, ld as unknown as Node, 2)).toBe(11)
  })

  it('算出的偏移能提取到点中的词（回归：以前数到末尾提取不到）', () => {
    const { b1, b2, textNodes } = bionicSegment()
    const text = '0123456789hello world'
    const at1 = 10 + offsetFromTextNodes(textNodes, b1 as unknown as Node, 1)
    expect(extractWord(text, at1)?.word).toBe('hello')
    const at2 = 10 + offsetFromTextNodes(textNodes, b2 as unknown as Node, 0)
    expect(extractWord(text, at2)?.word).toBe('world')
  })
})
