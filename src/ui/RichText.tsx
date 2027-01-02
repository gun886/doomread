// 把块的一段原文 [start, end) 连同格式区间、高亮画出来。只加样式，不改文字。
// 每个文字片段带 data-o（在块内的起始偏移），选中文字时据此换算回原文位置。

import type { ReactNode } from 'react'
import type { Block, Mark } from '../core/types'
import { t } from '../i18n'
import { useSettings } from '../app/settings'
import { hasLatin, splitBionic } from '../app/bionic'

/** 块内的高亮区间 */
export interface LocalHighlight {
  start: number
  end: number
  /** hl 用户高亮，hl-note 批注下划线，tts 听读正在读的句子 */
  cls: 'hl' | 'hl-note' | 'tts'
}

/** 块内某个位置上的批注标记（批注挂在别的帖子下时，在高亮文字旁提示） */
export interface LocalMarker {
  at: number
  onClick: () => void
}

interface Props {
  block: Block
  start: number
  end: number
  /** 脚注 noteId → 在本帖中的序号，用于显示上标 */
  noteNumbers?: Map<string, number>
  highlights?: LocalHighlight[]
  markers?: LocalMarker[]
}

export function RichText({ block, start, end, noteNumbers, highlights = [], markers = [] }: Props) {
  const [settings] = useSettings()
  const { text, marks } = block
  const spans = marks.filter((m) => m.type !== 'noteref' && m.end > start && m.start < end)
  const refs = marks.filter((m) => m.type === 'noteref' && m.start >= start && m.start <= end)
  const hls = highlights.filter((h) => h.end > start && h.start < end)
  const mks = markers.filter((m) => m.at >= start && m.at <= end)

  const cuts = new Set<number>([start, end])
  for (const m of [...spans, ...hls]) {
    cuts.add(Math.max(m.start, start))
    cuts.add(Math.min(m.end, end))
  }
  for (const r of refs) cuts.add(r.start)
  for (const m of mks) cuts.add(m.at)
  const points = [...cuts].sort((a, b) => a - b)

  const out: ReactNode[] = []
  points.forEach((p, i) => {
    for (const r of refs) {
      if (r.start === p && r.target && noteNumbers?.has(r.target)) {
        out.push(
          <sup key={`n${p}-${r.target}`} className="noteref" data-skip>
            {noteNumbers.get(r.target)}
          </sup>,
        )
      }
    }
    mks
      .filter((m) => m.at === p)
      .forEach((m, k) =>
        out.push(
          <button key={`m${p}-${k}`} className="note-marker" data-skip onClick={m.onClick} aria-label={t('viewNote')}>
            ✎
          </button>,
        ),
      )
    const next = points[i + 1]
    if (next === undefined || next === p) return
    const raw = text.slice(p, next)
    const covering = spans.filter((m) => m.start <= p && m.end >= next)
    // 仿生阅读：只在 data-o 片段内部拆分标粗，不增删字符，
    // domPointToBlock 数文字长度换算偏移，拆分后仍逐字对应原文。
    // 代码和链接不标粗，保持原样。
    let node: ReactNode =
      settings.bionic && hasLatin(raw) && !covering.some((m) => m.type === 'code' || m.type === 'link')
        ? splitBionic(raw).map((piece, k) =>
            piece.bold ? (
              <b key={k} className="bionic">
                {piece.text}
              </b>
            ) : (
              piece.text
            ),
          )
        : raw
    for (const m of covering) node = wrap(m, node, `${p}-${m.type}`)
    const cls = [...new Set(hls.filter((h) => h.start <= p && h.end >= next).map((h) => h.cls))]
    if (cls.length) node = <mark className={cls.join(' ')}>{node}</mark>
    out.push(
      <span key={p} data-o={p}>
        {node}
      </span>,
    )
  })
  return <>{out}</>
}

function wrap(m: Mark, node: ReactNode, key: string): ReactNode {
  switch (m.type) {
    case 'italic':
      return <em key={key}>{node}</em>
    case 'bold':
      return <strong key={key}>{node}</strong>
    case 'code':
      return <code key={key}>{node}</code>
    case 'link':
      return /^https?:/.test(m.href ?? '') ? (
        <a key={key} href={m.href} target="_blank" rel="noreferrer">
          {node}
        </a>
      ) : (
        <span key={key} className="inner-link">
          {node}
        </span>
      )
    case 'ruby':
      return (
        <ruby key={key}>
          {node}
          <rt data-skip>{m.ruby}</rt>
        </ruby>
      )
    default:
      return node
  }
}

/** 去掉范围末尾的换行（列表项、诗节的分隔符归在前一段） */
export function trimRange(text: string, start: number, end: number): [number, number] {
  while (end > start && text[end - 1] === '\n') end--
  return [start, end]
}

// ---------- 选区 → 原文位置 ----------

/** DOM 中的一个点 → [块 ID, 块内偏移]；不在正文文字里时返回 undefined */
export function domPointToBlock(node: Node, offset: number): [string, number] | undefined {
  const el = (node.nodeType === Node.TEXT_NODE ? node.parentElement : (node as Element))?.closest<HTMLElement>('[data-o]')
  if (!el) {
    // 选区端点落在元素边界上：取该位置的子节点
    if (node.nodeType === Node.ELEMENT_NODE) {
      const child = node.childNodes[offset] ?? node.childNodes[offset - 1]
      const target = child && (child.nodeType === Node.ELEMENT_NODE ? (child as Element) : child.parentElement)?.querySelector?.('[data-o]')
      if (target) {
        const atEnd = !node.childNodes[offset]
        return domPointToBlock(target, atEnd ? target.childNodes.length : 0)
      }
    }
    return undefined
  }
  const blockEl = el.closest<HTMLElement>('[data-block]')
  if (!blockEl) return undefined
  const base = Number(el.dataset.o)
  // 在片段内数出文字偏移，跳过上标、注音、标记按钮
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.parentElement?.closest('[data-skip]') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  })
  let count = 0
  if (node.nodeType === Node.TEXT_NODE) {
    for (let t = walker.nextNode(); t; t = walker.nextNode()) {
      if (t === node) return [blockEl.dataset.block!, base + count + offset]
      count += t.textContent?.length ?? 0
    }
    return undefined
  }
  // 元素节点：offset 是子节点序号
  const stop = node.childNodes[offset]
  for (let t = walker.nextNode(); t; t = walker.nextNode()) {
    if (stop && (stop === t || stop.contains(t) || stop.compareDocumentPosition(t) & Node.DOCUMENT_POSITION_FOLLOWING)) break
    count += t.textContent?.length ?? 0
  }
  return [blockEl.dataset.block!, base + count]
}
