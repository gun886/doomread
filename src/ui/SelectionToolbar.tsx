// 选中正文后弹出的工具栏：局部高亮、批注。

import { useEffect, useState, type RefObject } from 'react'
import { useUserData } from '../app/userdata'
import { useT } from '../i18n'
import { useReader } from './reader'
import { domPointToBlock } from './RichText'

interface Sel {
  start: number
  end: number
  top: number
  left: number
}

export function SelectionToolbar({ root }: { root: RefObject<HTMLElement | null> }) {
  const { lb, compose } = useReader()
  const { add } = useUserData()
  const t = useT()
  const [sel, setSel] = useState<Sel | null>(null)

  useEffect(() => {
    let timer: number | undefined
    const read = () => {
      const s = window.getSelection()
      if (!s || s.isCollapsed || s.rangeCount === 0 || !root.current) return setSel(null)
      const range = s.getRangeAt(0)
      if (!root.current.contains(range.commonAncestorContainer)) return setSel(null)
      const a = domPointToBlock(range.startContainer, range.startOffset)
      const b = domPointToBlock(range.endContainer, range.endOffset)
      if (!a || !b) return setSel(null)
      const pa = lb.index.blockStart.get(a[0])
      const pb = lb.index.blockStart.get(b[0])
      if (pa === undefined || pb === undefined) return setSel(null)
      const start = Math.min(pa + a[1], pb + b[1])
      const end = Math.max(pa + a[1], pb + b[1])
      if (end <= start) return setSel(null)
      const rect = range.getBoundingClientRect()
      setSel({ start, end, top: rect.top, left: rect.left + rect.width / 2 })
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
    window.getSelection()?.removeAllRanges()
    setSel(null)
  }
  const top = sel.top > 120 ? sel.top - 52 : sel.top + 28
  return (
    <div className="sel-toolbar" style={{ top, left: Math.max(70, Math.min(window.innerWidth - 70, sel.left)) }} onMouseDown={(e) => e.preventDefault()}>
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
    </div>
  )
}
