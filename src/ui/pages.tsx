import { useWindowVirtualizer } from '@tanstack/react-virtual'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ACCEPT, chapterPosts, imageUrl, useBook, useLibrary, type LoadedBook } from '../app/library'
import { href } from '../app/router'
import { useSettings } from '../app/settings'
import { useBookRecords, useUserData } from '../app/userdata'
import { chapterOf, postIndexAt, postRange, toAnchor, toPos } from '../core/anchor'
import type { Post } from '../core/types'
import { Avatar, initial, initialColor } from './Avatar'
import { Layout, TocNav, TopBar } from './Chrome'
import { MoreIcon, PinIcon } from './icons'
import { blockMap, chapterLabel, isCjkBook } from './labels'
import { PostCard, postPlainText } from './PostCard'
import { QuoteCardModal, renderQuoteCard } from './quoteCard'
import { ReaderProvider, type QuoteSelection } from './reader'
import { SelectionToolbar } from './SelectionToolbar'
import { useToast } from './toast'

const MAX_QUOTE_POSTS = 10

/** 把若干帖子画成引用卡片 */
async function makeQuoteCard(lb: LoadedBook, chapter: number, posts: Post[]): Promise<Blob> {
  const blockById = blockMap(lb.book.chapters[chapter])
  const paragraphs = posts.flatMap((p) => {
    const title = p.titleBlockId ? blockById.get(p.titleBlockId) : undefined
    return postPlainText(p, blockById, title).split('\n\n')
  })
  const { meta } = lb.book
  return renderQuoteCard({
    title: meta.title,
    author: meta.author,
    chapter: chapterLabel(lb, chapter),
    paragraphs,
    avatarUrl: meta.cover ? imageUrl(lb, meta.cover) : undefined,
    initial: initial(meta.title),
    color: initialColor(meta.title),
  })
}

/** 阅读进度文字：读到第几章、全书百分比 */
function useProgressLabel(lb: LoadedBook): { text: string; chapter: number; pos: number } | undefined {
  const { progress } = useUserData()
  const p = progress[lb.book.id]
  if (!p) return undefined
  const pos = toPos(lb.index, p.anchor)
  if (pos === undefined) return undefined
  const chapter = chapterOf(p.anchor.blockId)
  return { text: `读到 ${chapterLabel(lb, chapter)} · 全书 ${Math.floor((pos / Math.max(1, lb.index.total)) * 100)}%`, chapter, pos }
}

// ---------- 关注列表（书架） ----------

export function FollowingPage() {
  const { books, loading, error, importFile, loadSamples } = useLibrary()
  const toast = useToast()
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)

  const onFile = async (file: File | undefined) => {
    if (!file) return
    setBusy(true)
    const res = await importFile(file)
    setBusy(false)
    if (input.current) input.current.value = ''
    if (!res.ok) return toast(res.error)
    if (res.existed) toast('这本书已经在书架上了')
    location.hash = href.profile(res.bookId)
  }

  return (
    <>
      <TopBar title="关注" />
      <Layout>
        <button className="import-row" onClick={() => input.current?.click()} disabled={busy || loading}>
          <span className="import-plus">+</span>
          {busy ? '正在解析…' : '导入书籍（EPUB / Markdown）'}
        </button>
        <input ref={input} type="file" accept={ACCEPT} hidden onChange={(e) => onFile(e.target.files?.[0])} />
        {loading && <div className="empty">正在加载书架…</div>}
        {error && <div className="empty error">{error}</div>}
        <ul className="following">
          {[...books].sort((a, b) => b.lastReadAt - a.lastReadAt).map((lb) => (
            <FollowRow key={lb.book.id} lb={lb} />
          ))}
        </ul>
        {!loading && books.length === 0 && (
          <div className="empty">
            书架是空的，导入一本书开始阅读
            <div>
              <button
                className="link-btn"
                disabled={busy}
                onClick={async () => {
                  setBusy(true)
                  try {
                    await loadSamples()
                  } catch (err) {
                    toast(err instanceof Error ? err.message : String(err))
                  }
                  setBusy(false)
                }}
              >
                或者先看看示例书：《狂人日记》《爱丽丝梦游仙境》
              </button>
            </div>
          </div>
        )}
      </Layout>
    </>
  )
}

function FollowRow({ lb }: { lb: LoadedBook }) {
  const { removeBook } = useLibrary()
  const toast = useToast()
  const [menu, setMenu] = useState(false)
  const progress = useProgressLabel(lb)
  const { meta } = lb.book
  const del = async () => {
    setMenu(false)
    if (!confirm(`从书架删除《${meta.title}》？这本书的高亮、批注、书签和阅读进度会一起删除。`)) return
    await removeBook(lb.book.id)
    toast('已删除')
  }
  return (
    <li className="follow-item">
      <a className="follow-row" href={href.profile(lb.book.id)}>
        <Avatar lb={lb} size={44} />
        <div className="follow-info">
          <div className="name">{meta.title}</div>
          {meta.author && <div className="handle">@{meta.author}</div>}
          {progress && <div className="follow-progress">{progress.text}</div>}
          {meta.description && <div className="bio clamp-2">{meta.description}</div>}
        </div>
      </a>
      <span className="menu-wrap follow-menu">
        <button className="icon-btn" aria-label="更多" onClick={() => setMenu((m) => !m)}>
          <MoreIcon width={18} height={18} />
        </button>
        {menu && (
          <div className="menu" role="menu" onMouseLeave={() => setMenu(false)}>
            <button role="menuitem" className="danger" onClick={del}>
              从书架删除
            </button>
          </div>
        )}
      </span>
    </li>
  )
}

// ---------- 账号主页 ----------

export function ProfilePage({ bookId }: { bookId: string }) {
  const lb = useBook(bookId)
  const { loading } = useLibrary()
  if (!lb) return <Missing loading={loading} />
  return <Profile lb={lb} />
}

function Profile({ lb }: { lb: LoadedBook }) {
  const [drawer, setDrawer] = useState(false)
  const [card, setCard] = useState<Blob | null>(null)
  const toast = useToast()
  const progress = useProgressLabel(lb)
  const lost = useBookRecords(lb.book.id).filter((r) => r.lost).length
  const { meta } = lb.book

  const jumpTo = useCallback(
    (pos: number) => {
      location.hash = href.chapter(lb.book.id, chapterOf(toAnchor(lb.index, pos).blockId), pos)
    },
    [lb],
  )
  const startQuote = useCallback(
    (post: Post) => {
      makeQuoteCard(lb, post.chapter, [post]).then(setCard, (e) => toast(String(e)))
    },
    [lb, toast],
  )

  return (
    <ReaderProvider lb={lb} jumpTo={jumpTo} startQuote={startQuote}>
      <div data-cjk={isCjkBook(lb) || undefined}>
        <TopBar title={meta.title} back={href.following()} onMenu={() => setDrawer(true)} />
        <Layout sidebar={<TocNav lb={lb} open={drawer} onClose={() => setDrawer(false)} />}>
          <ProfileHeader lb={lb} />
          <div className="profile-actions">
            <a className="wide-btn" href={progress ? href.chapter(lb.book.id, progress.chapter, progress.pos) : href.chapter(lb.book.id, 0)}>
              {progress ? `继续阅读 · ${progress.text}` : '开始阅读'}
            </a>
          </div>
          {lost > 0 && <div className="notice">有 {lost} 条高亮或批注在当前版本中找不到原文位置，已暂时隐藏。</div>}
          <PinnedToc lb={lb} />
          <ChapterList lb={lb} />
        </Layout>
      </div>
      {card && <QuoteCardModal blob={card} title={meta.title} onClose={() => setCard(null)} />}
    </ReaderProvider>
  )
}

/** 主页头部：极简皮肤头像在右；经典皮肤有横幅，头像压在横幅左下角。横幅没有真实数据可填，只用纯色 */
function ProfileHeader({ lb }: { lb: LoadedBook }) {
  const [{ skin }] = useSettings()
  const { meta } = lb.book
  const text = (
    <div className="profile-text">
      <h1 className="profile-name">{meta.title}</h1>
      {meta.author && <div className="profile-handle">@{meta.author}</div>}
      {meta.description && <p className="profile-bio">{meta.description}</p>}
      {meta.date && <div className="profile-joined">加入于 {meta.date}</div>}
    </div>
  )
  if (skin === 'x') {
    return (
      <section className="profile profile-x">
        <div className="profile-banner" />
        <div className="profile-avatar-x">
          <Avatar lb={lb} size={134} />
        </div>
        {text}
      </section>
    )
  }
  return (
    <section className="profile">
      {text}
      <Avatar lb={lb} size={84} />
    </section>
  )
}

/** 置顶帖：目录。默认显示前 10 章 */
function PinnedToc({ lb }: { lb: LoadedBook }) {
  const [all, setAll] = useState(false)
  const n = lb.book.chapters.length
  const shown = all ? n : Math.min(n, 10)
  return (
    <article className="post pinned">
      <div className="post-avatar">
        <Avatar lb={lb} size={36} />
      </div>
      <div className="post-main">
        <header className="post-head">
          <span className="name">{lb.book.meta.title}</span>
          <span className="stamp pin">
            <PinIcon width={14} height={14} /> 置顶 · 目录
          </span>
        </header>
        <ol className="pinned-toc">
          {Array.from({ length: shown }, (_, i) => (
            <li key={i}>
              <a href={href.chapter(lb.book.id, i)}>{chapterLabel(lb, i)}</a>
            </li>
          ))}
        </ol>
        {n > 10 && !all && (
          <button className="replies-toggle" onClick={() => setAll(true)}>
            展开全部 {n} 章
          </button>
        )}
      </div>
    </article>
  )
}

function ChapterList({ lb }: { lb: LoadedBook }) {
  const [{ limit }] = useSettings()
  return (
    <>
      {lb.book.chapters.map((ch, i) => {
        const posts = chapterPosts(lb, i, limit)
        const main = posts[0]
        if (!main) return null
        return (
          <PostCard
            key={i}
            post={main}
            postIndex={0}
            blockById={blockMap(ch)}
            onOpen={() => (location.hash = href.chapter(lb.book.id, i))}
            footer={
              posts.length > 1 && (
                <a className="reply-count" href={href.chapter(lb.book.id, i)}>
                  {posts.length - 1} 条回复
                </a>
              )
            }
          />
        )
      })}
    </>
  )
}

// ---------- 章节详情页 ----------

export function ChapterPage({ bookId, chapter, at }: { bookId: string; chapter: number; at?: number }) {
  const lb = useBook(bookId)
  const { loading } = useLibrary()
  const [drawer, setDrawer] = useState(false)
  if (!lb || !lb.book.chapters[chapter]) return <Missing loading={loading} />
  return (
    <div data-cjk={isCjkBook(lb) || undefined}>
      <TopBar title={chapterLabel(lb, chapter)} back={href.profile(bookId)} onMenu={() => setDrawer(true)} />
      <Layout sidebar={<TocNav lb={lb} current={chapter} open={drawer} onClose={() => setDrawer(false)} />}>
        <Thread key={`${bookId}:${chapter}:${at ?? ''}`} lb={lb} chapter={chapter} at={at} />
      </Layout>
    </div>
  )
}

const TOPBAR = 56

/** 主帖 + 按顺序展开的回复，虚拟滚动 */
function Thread({ lb, chapter, at }: { lb: LoadedBook; chapter: number; at?: number }) {
  const [{ limit }] = useSettings()
  const { saveProgress } = useUserData()
  const { touchBook } = useLibrary()
  const toast = useToast()
  const posts = chapterPosts(lb, chapter, limit)
  const blockById = useMemo(() => blockMap(lb.book.chapters[chapter]), [lb, chapter])
  const listRef = useRef<HTMLDivElement>(null)
  const [offset, setOffset] = useState(0)
  useLayoutEffect(() => setOffset(listRef.current?.offsetTop ?? 0), [])

  const virtualizer = useWindowVirtualizer({
    count: posts.length,
    estimateSize: () => 160,
    overscan: 6,
    scrollMargin: offset,
    scrollPaddingStart: TOPBAR,
  })

  const scrollToPos = useCallback(
    (pos: number) => {
      const i = postIndexAt(posts, lb.index, pos)
      virtualizer.scrollToIndex(i, { align: 'start' })
      // 动态高度测量后再校正一次
      requestAnimationFrame(() => virtualizer.scrollToIndex(i, { align: 'start' }))
    },
    [posts, lb.index, virtualizer],
  )

  // ---------- 阅读进度 ----------

  /** 当前屏幕顶部那条帖子的开头位置 */
  const current = useRef<number | undefined>(at)
  const topPos = useCallback((): number | undefined => {
    const top = window.scrollY + TOPBAR
    const item = virtualizer.getVirtualItems().find((v) => v.end > top)
    if (!item) return undefined
    for (let i = item.index; i >= 0; i--) {
      const r = postRange(posts[i], lb.index)
      if (r) return r[0]
    }
    return undefined
  }, [virtualizer, posts, lb.index])

  useEffect(() => {
    touchBook(lb.book.id)
    let timer: number | undefined
    const save = () => {
      if (current.current !== undefined) saveProgress(lb, current.current)
    }
    const onScroll = () => {
      current.current = topPos() ?? current.current
      window.clearTimeout(timer)
      timer = window.setTimeout(save, 1000) // 停下 1 秒后保存
    }
    const onHide = () => document.visibilityState === 'hidden' && save()
    window.addEventListener('scroll', onScroll, { passive: true })
    document.addEventListener('visibilitychange', onHide)
    return () => {
      window.clearTimeout(timer)
      save()
      window.removeEventListener('scroll', onScroll)
      document.removeEventListener('visibilitychange', onHide)
    }
  }, [lb, topPos, saveProgress, touchBook])

  // 打开时定位：等列表位置量好后再滚，动态高度测量完再校正一次
  const restored = useRef(false)
  useEffect(() => {
    if (restored.current || at === undefined || offset === 0) return
    restored.current = true
    scrollToPos(at)
    const t = window.setTimeout(() => scrollToPos(at), 300)
    return () => window.clearTimeout(t)
  }, [offset, at, scrollToPos])

  // 换密度后回到同一句话
  const prevPosts = useRef(posts)
  useEffect(() => {
    if (prevPosts.current === posts) return
    prevPosts.current = posts
    if (current.current !== undefined) scrollToPos(current.current)
  }, [posts, scrollToPos])

  // ---------- 跳转（批注标记） ----------

  const jumpTo = useCallback(
    (pos: number) => {
      const ch = chapterOf(toAnchor(lb.index, pos).blockId)
      if (ch === chapter) scrollToPos(pos)
      else location.hash = href.chapter(lb.book.id, ch, pos)
    },
    [lb, chapter, scrollToPos],
  )

  // ---------- 引用卡片：选择连续的几条帖子 ----------

  const [anchorIdx, setAnchorIdx] = useState<number | null>(null)
  const [range, setRange] = useState<[number, number] | null>(null)
  const [card, setCard] = useState<Blob | null>(null)
  const startQuote = useCallback((_: Post, i: number) => {
    setAnchorIdx(i)
    setRange([i, i])
  }, [])
  const quote: QuoteSelection = useMemo(
    () => ({
      range,
      toggle: (i: number) => {
        if (anchorIdx === null) return
        const lo = Math.max(Math.min(anchorIdx, i), anchorIdx - MAX_QUOTE_POSTS + 1)
        const hi = Math.min(Math.max(anchorIdx, i), anchorIdx + MAX_QUOTE_POSTS - 1)
        setRange([lo, hi])
      },
    }),
    [range, anchorIdx],
  )
  const cancelQuote = () => {
    setRange(null)
    setAnchorIdx(null)
  }
  const generate = async () => {
    if (!range) return
    try {
      setCard(await makeQuoteCard(lb, chapter, posts.slice(range[0], range[1] + 1).filter((p) => p.kind !== 'section')))
      cancelQuote()
    } catch (e) {
      toast(String(e))
    }
  }

  const next = chapter + 1 < lb.book.chapters.length ? chapter + 1 : undefined
  return (
    <ReaderProvider lb={lb} jumpTo={jumpTo} startQuote={startQuote} quote={range ? quote : undefined}>
      <div ref={listRef} className="thread" style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
        {virtualizer.getVirtualItems().map((item) => {
          const post = posts[item.index]
          const nextPost = posts[item.index + 1]
          return (
            <div
              key={item.key}
              data-index={item.index}
              ref={virtualizer.measureElement}
              style={{ position: 'absolute', top: 0, left: 0, width: '100%', transform: `translateY(${item.start - offset}px)` }}
            >
              <PostCard
                post={post}
                postIndex={item.index}
                blockById={blockById}
                threadLine={!!nextPost && nextPost.kind !== 'section' && post.kind !== 'section'}
              />
            </div>
          )
        })}
      </div>
      <div className="thread-end">
        {next !== undefined ? (
          <a className="next-chapter" href={href.chapter(lb.book.id, next)}>
            下一章：{chapterLabel(lb, next)}
          </a>
        ) : (
          <div className="the-end">全书完</div>
        )}
      </div>
      <SelectionToolbar root={listRef} />
      {range && (
        <div className="quote-bar">
          <span>已选 {range[1] - range[0] + 1} 条 · 点击其他帖子扩展选择</span>
          <button className="chip" onClick={cancelQuote}>
            取消
          </button>
          <button className="chip active" onClick={generate}>
            生成图片
          </button>
        </div>
      )}
      {card && <QuoteCardModal blob={card} title={lb.book.meta.title} onClose={() => setCard(null)} />}
    </ReaderProvider>
  )
}

function Missing({ loading }: { loading: boolean }) {
  return (
    <>
      <TopBar title="" back={href.following()} />
      <Layout>
        <div className="empty">{loading ? '正在加载书架…' : '找不到这本书'}</div>
      </Layout>
    </>
  )
}

