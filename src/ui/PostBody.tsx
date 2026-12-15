import type { Block, Post, TextSegment } from '../core/types'
import { t } from '../i18n'
import { RichText, trimRange, type LocalHighlight, type LocalMarker } from './RichText'

interface Props {
  post: Post
  blockById: Map<string, Block>
  noteNumbers: Map<string, number>
  /** 块 ID → 块内高亮 */
  highlights?: Map<string, LocalHighlight[]>
  markers?: Map<string, LocalMarker[]>
}

/** 帖子正文：每段原文一个段落，合并的段落在视觉上仍分开 */
export function PostBody({ post, blockById, noteNumbers, highlights, markers }: Props) {
  if (post.segments.length === 0) return null
  return (
    <div className="post-text">
      {post.segments.map((seg, i) => {
        const block = blockById.get(seg.blockId)
        if (!block) return null
        return (
          <Segment
            key={`${seg.blockId}:${seg.start}`}
            block={block}
            seg={seg}
            noteNumbers={noteNumbers}
            continues={i === post.segments.length - 1 && post.continues}
            highlights={highlights?.get(block.id)}
            markers={markers?.get(block.id)}
          />
        )
      })}
    </div>
  )
}

interface SegmentProps {
  block: Block
  seg: TextSegment
  noteNumbers: Map<string, number>
  continues: boolean
  highlights?: LocalHighlight[]
  markers?: LocalMarker[]
}

function Segment({ block, seg, noteNumbers, continues, highlights, markers }: SegmentProps) {
  const [start, end] = trimRange(block.text, seg.start, seg.end)
  const tail = continues ? (
    <span className="continues" data-skip aria-label={t('continues')}>
      …
    </span>
  ) : null
  const rich = (a: number, b: number) => (
    <RichText block={block} start={a} end={b} noteNumbers={noteNumbers} highlights={highlights} markers={markers} />
  )

  if (block.type === 'list') {
    // 按换行拆出列表项；有序列表的编号按项在整个列表中的位置计算
    const items: [number, number][] = []
    let from = start
    for (let i = start; i <= end; i++) {
      if (i === end || block.text[i] === '\n') {
        if (i > from) items.push([from, i])
        from = i + 1
      }
    }
    const before = block.text.slice(0, start).split('\n').length - 1
    const Tag = block.ordered ? 'ol' : 'ul'
    return (
      <Tag className="seg seg-list" data-block={block.id} start={block.ordered ? (block.startNumber ?? 1) + before : undefined}>
        {items.map(([a, b]) => (
          <li key={a}>{rich(a, b)}</li>
        ))}
        {tail}
      </Tag>
    )
  }

  const cls = block.type === 'poem' ? 'seg seg-poem' : block.type === 'image' ? 'seg seg-caption' : 'seg'
  return (
    <p className={cls} data-block={block.id}>
      {rich(start, end)}
      {tail}
    </p>
  )
}
