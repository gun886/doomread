// 选中正文后弹出的工具栏：局部高亮、批注。
// 固定在屏幕底部居中，不再贴着选区——浏览器自带的复制/分享菜单就出现在
// 选区上方，两者贴在一起会互相遮挡（手机和文石都一样）。底部固定栏与
// 原生菜单各占一处，可以同时用；位置在引用栏（quote-bar）上方叠放。

import { useEffect, useRef, useState, type RefObject } from 'react'
import { useUserData } from '../app/userdata'
import { useT } from '../i18n'
import { useReader } from './reader'
import { domPointToBlock } from './RichText'

interface Sel {
  start: number
  end: number
}

export function SelectionToolbar({ root }: { root: RefObject<HTMLElement | null> }) {
  const { lb, compose } = useReader()
  const { add } = useUserData()
  const t = useT()
  const [sel, setSel] = useState<Sel | null>(null)
  // 正在点工具栏按钮的时刻：点按会让选区先塌陷、触发 selectionchange，
  // 若立刻把 sel 清掉，慢设备（文石）上 click 还没到按钮就先卸载了。
  // 这段窗口内忽略“选区没了”的清空，动作本身用已存好的 start/end。
  const actingAt = useRef(0)

  useEffect(() => {
    let timer: number | undefined
    const read = () => {
      const clear = () => {
        if (Date.now() - actingAt.current < 1000) return
        setSel(null)
      }
      const s = window.getSelection()
      if (!s || s.isCollapsed || s.rangeCount === 0 || !root.current) return clear()
      const range = s.getRangeAt(0)
      if (!root.current.contains(range.commonAncestorContainer)) return clear()
      const a = domPointToBlock(range.startContainer, range.startOffset)
      const b = domPointToBlock(range.endContainer, range.endOffset)
      if (!a || !b) return clear()
      const pa = lb.index.blockStart.get(a[0])
      const pb = lb.index.blockStart.get(b[0])
      if (pa === undefined || pb === undefined) return clear()
      const start = Math.min(pa + a[1], pb + b[1])
      const end = Math.max(pa + a[1], pb + b[1])
      if (end <= start) return clear()
      setSel({ start, end })
    }
    const onChange = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(read, 250)
    }
    document.addEventListener('selectionchange', onChange)
    window.addEventListener('scroll', onChange, { passive: true })
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('selectionchange', onChange)
      window.removeEventListener('scroll', onChange)
    }
  }, [lb, root])

  if (!sel) return null
  const done = () => {
    actingAt.current = 0
    window.getSelection()?.removeAllRanges()
    setSel(null)
  }
  const press = (e: { preventDefault: () => void }) => {
    actingAt.current = Date.now()
    e.preventDefault()
  }
  return (
    <div
      className="sel-toolbar"
      onMouseDown={press}
      onTouchStart={() => {
        actingAt.current = Date.now()
      }}
      onPointerDown={() => {
        // 只记时刻、不 preventDefault：取消 pointerdown/touchstart 可能连 click 一起吞掉
        actingAt.current = Date.now()
      }}
    >
      <button
        onClick={async () => {
          await add(lb, 'highlight', sel.start, sel.end)
          done()
        }}
      >
        {t('actHighlight')}
      </button>
      <button
        onClick={() => {
          compose({ start: sel.start, end: sel.end })
          done()
        }}
      >
        {t('actNote')}
      </button>
      <button className="sel-toolbar-close" aria-label={t('cancel')} onClick={done}>
        ×
      </button>
    </div>
  )
}
