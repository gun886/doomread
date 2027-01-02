// 光标点 (node, offset) 在一组文字节点中排第几个字符。
// 仿生阅读把词头拆进嵌套 <b> 后，caretRangeFromPoint 常返回元素节点
// （如 <b>hel</b> offset=1）；旧算法只认子节点序号，数不到嵌套层，
// 会一路数到片段末尾，点词偏移落在空格/标点上，词卡就不弹了。
// 这里按文档顺序逐个文字节点判断它在光标之前还是之后。

const PRECEDING = 2 // Node.DOCUMENT_POSITION_PRECEDING：对方在自己之前
const FOLLOWING = 4 // Node.DOCUMENT_POSITION_FOLLOWING：对方在自己之后
const CONTAINED_BY = 16 // Node.DOCUMENT_POSITION_CONTAINED_BY：对方是自己的后代

/**
 * textNodes 是某个 data-o 片段内按文档顺序的文字节点（已跳过 data-skip）。
 * 返回光标点之前有多少个字符；光标不在这些文字里时仍返回最接近的位置。
 */
export function offsetFromTextNodes(textNodes: Node[], node: Node, offset: number): number {
  let count = 0
  for (const t of textNodes) {
    const len = t.textContent?.length ?? 0
    if (t === node) return count + Math.min(offset, len)
    const rel = node.compareDocumentPosition(t)
    if (rel & CONTAINED_BY) {
      // 文字在光标元素内部：看它属于光标元素的第几个子节点，
      // 子节点序号 < offset 的整段都在光标之前。
      let child: Node = t
      while (child.parentNode && child.parentNode !== node) child = child.parentNode
      const idx = Array.prototype.indexOf.call(node.childNodes, child)
      if (idx >= 0 && idx < offset) {
        count += len
        continue
      }
      break
    }
    if (rel & PRECEDING) {
      count += len
      continue
    }
    if (rel & FOLLOWING) break
    count += len
  }
  return count
}
