// 帖子卡片（“极简”皮肤）。见 spec“帖子元数据槽位”“用户数据与锚定”“UI 设计规范”。

import { useMemo, useState, type ReactNode } from 'react'
import { useSettings } from '../app/settings'
import { useUserData } from '../app/userdata'
import { overlaps, postProgress, postRange, recordRange, type UserRecord } from '../core/anchor'
import type { Block, Post } from '../core/types'
import { Attachment } from './Attachment'
import { Avatar, UserAvatar } from './Avatar'
import { BookmarkIcon, HeartIcon, MoreIcon, ReplyIcon, RepostIcon, ShareIcon } from './icons'
import { PostBody } from './PostBody'
import { useReader } from './reader'
import { RichText, trimRange, type LocalHighlight, type LocalMarker } from './RichText'
import { useToast } from './toast'

interface Props {
  post: Post
  /** 在本章帖子中的序号（从 0 起） */
  postIndex: number
  blockById: Map<string, Block>
  /** 画出连到下一条帖子的线 */
  threadLine?: boolean
  /** 点击正文时（主页上点击进入章节） */
  onOpen?: () => void
  footer?: ReactNode
}

export function PostCard({ post, postIndex, blockById, threadLine, onOpen, footer }: Props) {
  const { lb, records, jumpTo, startQuote, quote, compose } = useReader()
  const { add, remove } = useUserData()
  const [{ skin }] = useSettings()
  const toast = useToast()
  const [menu, setMenu] = useState(false)

  const noteNumbers = useMemo(() => new Map(post.footnotes.map((id, i) => [id, i + 1])), [post.footnotes])
  const range = useMemo(() => postRange(post, lb.index), [post, lb.index])

  // 与本帖原文范围重叠的用户数据
  const mine = useMemo(() => {
    if (!range) return []
    return records
      .map((r) => ({ r, rr: recordRange(lb.index, r) }))
      .filter((x): x is { r: UserRecord; rr: [number, number] } => !!x.rr && (x.r.type === 'bookmark' ? x.rr[0] >= range[0] && x.rr[0] < range[1] : overlaps(x.rr, range)))
  }, [records, range, lb.index])

  const highlights = mine.filter((x) => x.r.type === 'highlight')
  const notes = mine.filter((x) => x.r.type === 'note')
  const notesHere = notes.filter((x) => x.rr[0] >= range![0]).sort((a, b) => a.r.createdAt - b.r.createdAt)
  const bookmark = mine.find((x) => x.r.type === 'bookmark')

  // 换算成各块内的高亮区间和批注标记
  const { localHl, localMarkers } = useMemo(() => {
    const localHl = new Map<string, LocalHighlight[]>()
    const localMarkers = new Map<string, LocalMarker[]>()
    const blocks = new Set([...post.segments.map((s) => s.blockId), ...(post.attachment?.kind === 'quote' ? [post.attachment.blockId] : [])])
    for (const id of blocks) {
      const bs = lb.index.blockStart.get(id)!
      const list: LocalHighlight[] = []
      for (const { r, rr } of mine) {
        if (r.type === 'bookmark') continue
        list.push({ start: rr[0] - bs, end: rr[1] - bs, cls: r.type === 'note' ? 'hl-note' : 'hl' })
      }
      localHl.set(id, list)
    }
    // 批注开头在前面的帖子里：在本帖高亮文字的末尾放标记，点击跳过去
    if (range) {
      for (const { r, rr } of mine) {
        if (r.type !== 'note' || rr[0] >= range[0]) continue
        const at = Math.min(rr[1], range[1])
        const seg = post.segments.find((s) => {
          const bs = lb.index.blockStart.get(s.blockId)!
          return bs + s.start < at && at <= bs + s.end
        })
        if (!seg) continue
        const bs = lb.index.blockStart.get(seg.blockId)!
        const [, end] = trimRange(blockById.get(seg.blockId)!.text, seg.start, seg.end)
        const list = localMarkers.get(seg.blockId) ?? []
        list.push({ at: Math.min(at - bs, end), onClick: () => jumpTo(rr[0]) })
        localMarkers.set(seg.blockId, list)
      }
    }
    return { localHl, localMarkers }
  }, [mine, post, lb.index, range, blockById, jumpTo])

  if (post.kind === 'section') return <SectionPost post={post} blockById={blockById} />

  const pct = Math.floor(postProgress(post, lb.index) * 100)
  const title = post.titleBlockId ? blockById.get(post.titleBlockId) : undefined
  const selecting = !!quote?.range
  const selected = selecting && postIndex >= quote!.range![0] && postIndex <= quote!.range![1]

  // ---------- 互动 ----------

  const like = async () => {
    if (!range) return
    if (highlights.length === 0) {
      await add(lb, 'highlight', range[0], range[1])
      return
    }
    const spills = highlights.some((x) => x.rr[0] < range[0] || x.rr[1] > range[1])
    if (spills && !confirm('这段高亮跨越了多条帖子，取消将删除整段高亮。继续吗？')) return
    await remove(highlights.map((x) => x.r.id))
  }

  const toggleBookmark = async () => {
    setMenu(false)
    if (bookmark) {
      await remove([bookmark.r.id])
      toast('已取消书签')
    } else if (range) {
      await add(lb, 'bookmark', range[0], range[0] + 1)
      toast('已加入书签')
    }
  }

  const share = async () => {
    setMenu(false)
    const text = postPlainText(post, blockById, title)
    const credit = `——《${lb.book.meta.title}》${lb.book.meta.author ?? ''}`
    const full = `${text}\n\n${credit}`
    if (navigator.share) {
      try {
        await navigator.share({ text: full })
        return
      } catch (e) {
        if ((e as Error).name === 'AbortError') return
      }
    }
    await navigator.clipboard.writeText(full)
    toast('原文已复制')
  }

  return (
    <>
      {post.separatorBefore && <hr className="scene-break" />}
      <article
        className={['post', threadLine && 'has-line', selecting && 'selecting', selected && 'selected'].filter(Boolean).join(' ')}
        onClick={selecting ? () => quote!.toggle(postIndex) : undefined}
      >
        <div className="post-avatar">
          <Avatar lb={lb} size={36} />
        </div>
        <div className="post-main">
          <header className="post-head">
            <span className="name">{lb.book.meta.title}</span>
            {lb.book.meta.author && <span className="handle-inline">@{lb.book.meta.author}</span>}
            {bookmark && <BookmarkIcon className="bookmarked" width={14} height={14} aria-label="已加书签" />}
            <time className="stamp">
              第{post.chapter + 1}章 · 全书 {pct}%
            </time>
            {selecting ? (
              <span className={selected ? 'select-dot on' : 'select-dot'} aria-hidden />
            ) : (
              <span className="menu-wrap">
                <button className="icon-btn more" aria-label="更多" aria-expanded={menu} onClick={() => setMenu((m) => !m)}>
                  <MoreIcon width={18} height={18} />
                </button>
                {menu && (
                  <div className="menu" role="menu" onMouseLeave={() => setMenu(false)}>
                    {skin !== 'x' && (
                      <button role="menuitem" onClick={toggleBookmark} disabled={!range}>
                        {bookmark ? '取消书签' : '加入书签'}
                      </button>
                    )}
                    <button role="menuitem" onClick={share} disabled={!range}>
                      分享原文
                    </button>
                  </div>
                )}
              </span>
            )}
          </header>
          <div className={onOpen && !selecting ? 'post-content clickable' : 'post-content'} onClick={selecting ? undefined : onOpen}>
            {title && (
              <h2 className="post-title" data-block={title.id}>
                <RichText block={title} start={0} end={title.text.length} />
              </h2>
            )}
            <PostBody post={post} blockById={blockById} noteNumbers={noteNumbers} highlights={localHl} markers={localMarkers} />
            {post.attachment && <Attachment att={post.attachment} lb={lb} blockById={blockById} highlights={localHl} />}
          </div>
          <div className="post-index">
            {post.index}/{post.total}
          </div>
          {!selecting && (
            <div className="actions">
              {actionOrder(skin).map((key) => {
                switch (key) {
                  case 'like':
                    return (
                      <button key={key} className={highlights.length ? 'action act-like on' : 'action act-like'} aria-label="高亮" aria-pressed={highlights.length > 0} onClick={like} disabled={!range}>
                        <HeartIcon fill={highlights.length ? 'currentColor' : 'none'} />
                      </button>
                    )
                  case 'reply':
                    return (
                      <button key={key} className="action act-reply" aria-label="批注" onClick={() => range && compose({ start: range[0], end: range[1] })} disabled={!range}>
                        <ReplyIcon />
                      </button>
                    )
                  case 'repost':
                    return (
                      <button key={key} className="action act-repost" aria-label="生成引用卡片" onClick={() => startQuote(post, postIndex)} disabled={!range}>
                        <RepostIcon />
                      </button>
                    )
                  case 'bookmark':
                    return (
                      <button key={key} className={bookmark ? 'action act-bookmark on' : 'action act-bookmark'} aria-label="书签" aria-pressed={!!bookmark} onClick={toggleBookmark} disabled={!range}>
                        <BookmarkIcon fill={bookmark ? 'currentColor' : 'none'} />
                      </button>
                    )
                  case 'share':
                    return (
                      <button key={key} className="action act-share" aria-label="分享原文" onClick={share} disabled={!range}>
                        <ShareIcon />
                      </button>
                    )
                }
              })}
            </div>
          )}
          {post.footnotes.length > 0 && <Footnotes ids={post.footnotes} />}
          {notesHere.length > 0 && <Notes notes={notesHere.map((x) => x.r)} />}
          {footer}
        </div>
      </article>
    </>
  )
}

type ActionKey = 'like' | 'reply' | 'repost' | 'bookmark' | 'share'

/** 互动栏按平台原有顺序排列；平台互动栏里没有的动作（极简皮肤的书签）放进“…”菜单 */
function actionOrder(skin: string): ActionKey[] {
  return skin === 'x' ? ['reply', 'repost', 'like', 'bookmark', 'share'] : ['like', 'reply', 'repost', 'share']
}

/** 帖子的纯文本（分享、引用卡片用） */
export function postPlainText(post: Post, blockById: Map<string, Block>, title?: Block): string {
  const parts: string[] = []
  if (title) parts.push(title.text.replace(/\n/g, ' '))
  for (const s of post.segments) {
    const b = blockById.get(s.blockId)
    if (!b) continue
    const [a, e] = trimRange(b.text, s.start, s.end)
    parts.push(b.text.slice(a, e))
  }
  if (post.attachment?.kind === 'quote') {
    const b = blockById.get(post.attachment.blockId)
    if (b) parts.push(b.text.slice(...trimRange(b.text, post.attachment.start, post.attachment.end)))
  }
  return parts.join('\n\n')
}

/** 脚注：默认折叠为“查看 n 条回复” */
function Footnotes({ ids }: { ids: string[] }) {
  const { lb } = useReader()
  const [open, setOpen] = useState(false)
  const notes = ids.map((id) => lb.book.footnotes[id]).filter(Boolean)
  if (notes.length === 0) return null
  if (!open) {
    return (
      <button className="replies-toggle" onClick={() => setOpen(true)}>
        查看 {notes.length} 条回复
      </button>
    )
  }
  return (
    <div className="replies">
      {notes.map((n, i) => (
        <div key={n.id} className="reply">
          <Avatar lb={lb} size={24} />
          <div>
            <div className="reply-head">
              <span className="name">{lb.book.meta.title}</span>
              <span className="stamp">注 {i + 1}</span>
            </div>
            {n.text.split('\n').map((_, k, all) => {
              const start = all.slice(0, k).reduce((s, p) => s + p.length + 1, 0)
              return (
                <p key={k} className="seg">
                  <RichText block={n} start={start} end={start + all[k].length} />
                </p>
              )
            })}
          </div>
        </div>
      ))}
    </div>
  )
}

/** 批注：以用户自己的身份作为二级回复 */
function Notes({ notes }: { notes: UserRecord[] }) {
  const { compose } = useReader()
  const { remove } = useUserData()
  const [{ nickname }] = useSettings()
  const name = nickname || '我'
  return (
    <div className="replies">
      {notes.map((n) => (
        <div key={n.id} className="reply note-reply">
          <UserAvatar name={name} size={24} />
          <div>
            <div className="reply-head">
              <span className="name">{name}</span>
              <span className="stamp">{formatTime(n.updatedAt)}</span>
            </div>
            <p className="seg note-text">{n.note}</p>
            <div className="note-actions">
              <button onClick={() => compose({ record: n })}>编辑</button>
              <button onClick={() => confirm('删除这条批注？') && void remove([n.id])}>删除</button>
            </div>
          </div>
        </div>
      ))}
    </div>
  )
}

function formatTime(t: number): string {
  const d = new Date(t)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function SectionPost({ post, blockById }: { post: Post; blockById: Map<string, Block> }) {
  const seg = post.segments[0]
  const block = seg && blockById.get(seg.blockId)
  return (
    <>
      {post.separatorBefore && <hr className="scene-break" />}
      <div className="section-post" data-block={block?.id}>
        {block && <RichText block={block} start={0} end={block.text.length} />}
      </div>
    </>
  )
}
