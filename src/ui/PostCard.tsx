// 帖子卡片，三种皮肤共用结构，样式由 CSS 区分。见 spec“帖子元数据槽位”“用户数据与锚定”“UI 设计规范”。

import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { href } from '../app/router'
import { useSettings, type Skin } from '../app/settings'
import { useUserData } from '../app/userdata'
import {
  blockOffsetToText,
  buildSpeakable,
  pauseSpeech,
  resumeSpeech,
  setSpeechRate,
  speechSupported,
  SPEECH_RATES,
  startSpeech,
  stopSpeech,
  textRangeToBlocks,
  useSpeechState,
  type SpeakPiece,
} from '../app/speech'
import { lowPerfDevice } from '../app/perf'
import { getTranslation, needsTranslation } from '../app/translate'
import { overlaps, postProgress, postRange, recordRange, type UserRecord } from '../core/anchor'
import type { Block, Post } from '../core/types'
import { Attachment } from './Attachment'
import { Avatar, UserAvatar } from './Avatar'
import { useLocale, useT } from '../i18n'
import { BookmarkIcon, HeartIcon, MoreIcon, PauseIcon, PlayIcon, ReplyIcon, RepostIcon, ShareIcon, SpeakerIcon, StopIcon, ThumbIcon } from './icons'
import { PostBody } from './PostBody'
import { useReader } from './reader'
import { domPointToBlock, RichText, trimRange, type LocalHighlight, type LocalMarker } from './RichText'
import { useToast } from './toast'
import { WordCard, type WordTap } from './WordCard'
import { extractWord, sentenceAround } from '../app/lookup'

// 点词卡静态打包进主包：以前懒加载 chunk，部署换哈希后旧页面点词会
// 静默加载失败、词卡不弹。生词同步代码仍在存词时才动态加载。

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
  /** 头像和书名链接到书的主页（首页推荐里用） */
  linkProfile?: boolean
  /** 是否在这条帖子后紧跟中文译文帖子（目录式列表里关掉） */
  bilingual?: boolean
}

export function PostCard({ post, postIndex, blockById, threadLine, onOpen, footer, linkProfile, bilingual = true }: Props) {
  const { lb, records, jumpTo, startQuote, quote, compose } = useReader()
  const { add, remove } = useUserData()
  const [{ skin, bilingual: bilingualOn, translateEmail, deepseekKey, speechRate }, updateSettings] = useSettings()
  const toast = useToast()
  const t = useT()
  const [menu, setMenu] = useState(false)
  const [wordTap, setWordTap] = useState<WordTap | null>(null)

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

  // ---------- 听读 ----------
  const speech = useSpeechState()
  const postId = `${lb.book.id}:${post.chapter}:${post.index}:${post.segments[0]?.blockId ?? ''}:${post.segments[0]?.start ?? 0}`
  const active = speech?.postId === postId ? speech : null
  const selecting = !!quote?.range
  // 墨水屏（文石）只看字：不建朗读文本、不出朗读按钮；手机照常
  const noSpeech = lowPerfDevice()
  const doc = useMemo(() => {
    if (noSpeech) return buildSpeakable([])
    const pieces: SpeakPiece[] = []
    const titleBlock = post.titleBlockId ? blockById.get(post.titleBlockId) : undefined
    if (titleBlock) pieces.push({ blockId: titleBlock.id, start: 0, text: titleBlock.text.replace(/\n/g, ' ') })
    for (const seg of post.segments) {
      const b = blockById.get(seg.blockId)
      if (!b) continue
      const [a, e] = trimRange(b.text, seg.start, seg.end)
      pieces.push({ blockId: b.id, start: a, text: b.text.slice(a, e) })
    }
    if (post.attachment?.kind === 'quote') {
      const b = blockById.get(post.attachment.blockId)
      if (b) {
        const [a, e] = trimRange(b.text, post.attachment.start, post.attachment.end)
        pieces.push({ blockId: b.id, start: a, text: b.text.slice(a, e) })
      }
    }
    return buildSpeakable(pieces)
  }, [post, blockById, noSpeech])
  const canListen = !noSpeech && post.kind !== 'section' && speechSupported() && doc.text.trim().length > 0
  // 正在读的句子叠加到原有高亮上
  const mergedHl = useMemo(() => {
    if (!active) return localHl
    const merged = new Map([...localHl].map(([id, list]) => [id, [...list]]))
    for (const r of textRangeToBlocks(doc, active.sentenceStart, active.sentenceEnd)) {
      const list = merged.get(r.blockId) ?? []
      list.push({ start: r.start, end: r.end, cls: 'tts' })
      merged.set(r.blockId, list)
    }
    return merged
  }, [localHl, active, doc])
  // 帖子卸载（翻页、滚动出虚拟列表）或进入引用多选时停掉本条朗读
  useEffect(() => () => stopSpeech(postId), [postId])
  useEffect(() => {
    if (selecting) stopSpeech(postId)
  }, [selecting, postId])

  if (post.kind === 'section') return <SectionPost post={post} blockById={blockById} />

  const pct = Math.floor(postProgress(post, lb.index) * 100)
  const title = post.titleBlockId ? blockById.get(post.titleBlockId) : undefined
  const selected = selecting && postIndex >= quote!.range![0] && postIndex <= quote!.range![1]

  // ---------- 互动 ----------

  const like = async () => {
    if (!range) return
    if (highlights.length === 0) {
      await add(lb, 'highlight', range[0], range[1])
      return
    }
    const spills = highlights.some((x) => x.rr[0] < range[0] || x.rr[1] > range[1])
    if (spills && !confirm(t('highlightSpillConfirm'))) return
    await remove(highlights.map((x) => x.r.id))
  }

  const toggleBookmark = async () => {
    setMenu(false)
    if (bookmark) {
      await remove([bookmark.r.id])
      toast(t('bookmarkRemoved'))
    } else if (range) {
      await add(lb, 'bookmark', range[0], range[0] + 1)
      toast(t('bookmarkAdded'))
    }
  }

  const share = async () => {
    setMenu(false)
    const text = postPlainText(post, blockById, title)
    const credit = t('shareCredit', { book: t('bookTitle', { title: lb.book.meta.title }), author: lb.book.meta.author ?? '' })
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
    toast(t('copied'))
  }

  const toggleListen = () => {
    if (active?.status === 'playing') pauseSpeech()
    else if (active) resumeSpeech()
    else startSpeech(postId, doc, 0, speechRate)
  }

  const changeRate = (rate: number) => {
    updateSettings({ speechRate: rate })
    if (active) setSpeechRate(rate)
  }

  // 点正文里的英文词：弹小卡查释义；手机另可存生词，文石只查不存。
  // 点中文或空白处保持原行为。
  // 有选区时不读也不跳走，保住划线/批注；多选引用模式下不读（整帖点击是勾选）。
  const onContentClick = (e: MouseEvent) => {
    if (selecting) return
    const target = e.target as Element
    if (target.closest('a, button, [data-skip]') || !target.closest('[data-o]')) {
      onOpen?.()
      return
    }
    const sel = window.getSelection()
    if (sel && !sel.isCollapsed && sel.toString().trim()) {
      // 选中单个英文词再点它：直接弹词卡（长按选词是常见查词手势）；
      // 选中短语/整句则保住选区，交给底部工具栏高亮/批注/解析/存短语。
      const picked = sel.toString().trim()
      const anchor = sel.anchorNode
      if (/^[A-Za-z][A-Za-z'’\-]*$/.test(picked) && anchor && (e.currentTarget as Element).contains(anchor)) {
        const at = domPointToBlock(anchor, sel.anchorOffset)
        const block = at && blockById.get(at[0])
        const found = block && at ? extractWord(block.text, at[1]) : undefined
        if (block && found && found.word.toLowerCase() === picked.toLowerCase()) {
          sel.removeAllRanges()
          setWordTap({
            word: found.word,
            sentence: sentenceAround(block.text, found.start, found.end),
            bookTitle: lb.book.meta.title,
            speechOffset: canListen ? clickTextOffset(e, doc) : undefined,
          })
          return
        }
      }
      return
    }
    const at = clickBlockPoint(e)
    const block = at && blockById.get(at[0])
    if (block && at && /[A-Za-z]/.test(block.text[Math.min(at[1], block.text.length - 1)] ?? '')) {
      const found = extractWord(block.text, at[1])
      if (found) {
        setWordTap({
          word: found.word,
          sentence: sentenceAround(block.text, found.start, found.end),
          bookTitle: lb.book.meta.title,
          speechOffset: canListen ? clickTextOffset(e, doc) : undefined,
        })
      }
      return
    }
    if (!canListen) {
      onOpen?.()
      return
    }
    const offset = clickTextOffset(e, doc)
    if (offset === undefined) {
      onOpen?.()
      return
    }
    startSpeech(postId, doc, offset, speechRate)
  }

  return (
    <>
      {post.separatorBefore && <hr className="scene-break" />}
      <article
        className={['post', `kind-${post.kind}`, threadLine && 'has-line', selecting && 'selecting', selected && 'selected'].filter(Boolean).join(' ')}
        onClick={selecting ? () => quote!.toggle(postIndex) : undefined}
        data-first-reply={post.kind === 'reply' && postIndex === 1 ? t('comments') : undefined}
      >
        <div className="post-avatar">
          {linkProfile ? (
            <a href={href.profile(lb.book.id)} tabIndex={-1} aria-hidden>
              <Avatar lb={lb} size={36} />
            </a>
          ) : (
            <Avatar lb={lb} size={36} />
          )}
        </div>
        <div className="post-main">
          <header className="post-head">
            {linkProfile ? (
              <a className="name" href={href.profile(lb.book.id)}>
                {lb.book.meta.title}
              </a>
            ) : (
              <span className="name">{lb.book.meta.title}</span>
            )}
            {lb.book.meta.author && <span className="handle-inline">@{lb.book.meta.author}</span>}
            {bookmark && <BookmarkIcon className="bookmarked" width={14} height={14} aria-label={t('bookmarked')} />}
            <time className="stamp">{t('stamp', { n: post.chapter + 1, pct })}</time>
            {selecting ? (
              <span className={selected ? 'select-dot on' : 'select-dot'} aria-hidden />
            ) : (
              <span className="menu-wrap">
                <button className="icon-btn more" aria-label={t('more')} aria-expanded={menu} onClick={() => setMenu((m) => !m)}>
                  <MoreIcon width={18} height={18} />
                </button>
                {menu && (
                  <div className="menu" role="menu" onMouseLeave={() => setMenu(false)}>
                    {!actionOrder(skin).includes('bookmark') && (
                      <button role="menuitem" onClick={toggleBookmark} disabled={!range}>
                        {bookmark ? t('removeBookmark') : t('addBookmark')}
                      </button>
                    )}
                    <button role="menuitem" onClick={share} disabled={!range}>
                      {t('actShare')}
                    </button>
                  </div>
                )}
              </span>
            )}
          </header>
          <div className={onOpen && !selecting ? 'post-content clickable' : 'post-content'} onClick={onContentClick}>
            {title && (
              <h2 className="post-title" data-block={title.id}>
                <RichText block={title} start={0} end={title.text.length} highlights={mergedHl.get(title.id)} />
              </h2>
            )}
            <PostBody post={post} blockById={blockById} noteNumbers={noteNumbers} highlights={mergedHl} markers={localMarkers} />
            {post.attachment && <Attachment att={post.attachment} lb={lb} blockById={blockById} highlights={mergedHl} />}
          </div>
          <div className="post-index">
            {post.index}/{post.total}
          </div>
          {!selecting && (
            <div className="actions">
              {actionOrder(skin).map((key) => {
                // 卡片皮肤的互动栏带文字；章节里的评论只显示图标（由 CSS 隐藏文字）
                const label = (k: Parameters<typeof t>[0]) => skin === 'weibo' && <span className="action-label">{t(k)}</span>
                switch (key) {
                  case 'like':
                    return (
                      <button key={key} className={highlights.length ? 'action act-like on' : 'action act-like'} aria-label={t('actHighlight')} aria-pressed={highlights.length > 0} onClick={like} disabled={!range}>
                        {skin === 'weibo' ? <ThumbIcon fill={highlights.length ? 'currentColor' : 'none'} /> : <HeartIcon fill={highlights.length ? 'currentColor' : 'none'} />}
                        {label('actLikeLabel')}
                      </button>
                    )
                  case 'reply':
                    return (
                      <button key={key} className="action act-reply" aria-label={t('actNote')} onClick={() => range && compose({ start: range[0], end: range[1] })} disabled={!range}>
                        <ReplyIcon />
                        {label('actCommentLabel')}
                      </button>
                    )
                  case 'repost':
                    return (
                      <button key={key} className="action act-repost" aria-label={t('actQuote')} onClick={() => startQuote(post, postIndex)} disabled={!range}>
                        <RepostIcon />
                        {label('actRepostLabel')}
                      </button>
                    )
                  case 'bookmark':
                    return (
                      <button key={key} className={bookmark ? 'action act-bookmark on' : 'action act-bookmark'} aria-label={t('actBookmark')} aria-pressed={!!bookmark} onClick={toggleBookmark} disabled={!range}>
                        <BookmarkIcon fill={bookmark ? 'currentColor' : 'none'} />
                      </button>
                    )
                  case 'share':
                    return (
                      <button key={key} className="action act-share" aria-label={t('actShare')} onClick={share} disabled={!range}>
                        <ShareIcon />
                      </button>
                    )
                }
              })}
              {canListen && (
                <button
                  className={active ? 'action act-listen on' : 'action act-listen'}
                  aria-label={active?.status === 'playing' ? t('speechPause') : active ? t('speechResume') : t('actListen')}
                  aria-pressed={!!active}
                  onClick={toggleListen}
                >
                  {active?.status === 'playing' ? <PauseIcon /> : <SpeakerIcon />}
                  {skin === 'weibo' && <span className="action-label">{t('actListenLabel')}</span>}
                </button>
              )}
            </div>
          )}
          {active && !selecting && (
            <div className="speech-bar">
              <button
                className="speech-btn"
                aria-label={active.status === 'playing' ? t('speechPause') : t('speechResume')}
                onClick={toggleListen}
              >
                {active.status === 'playing' ? <PauseIcon width={18} height={18} /> : <PlayIcon width={18} height={18} />}
              </button>
              <button className="speech-btn" aria-label={t('speechStop')} onClick={() => stopSpeech(postId)}>
                <StopIcon width={18} height={18} />
              </button>
              <span className="speech-rates" role="group" aria-label={t('speechRate')}>
                {SPEECH_RATES.map((r) => (
                  <button
                    key={r}
                    className={active.rate === r ? 'speech-rate on' : 'speech-rate'}
                    aria-pressed={active.rate === r}
                    onClick={() => changeRate(r)}
                  >
                    {r}×
                  </button>
                ))}
              </span>
            </div>
          )}
          {post.footnotes.length > 0 && <Footnotes ids={post.footnotes} />}
          {notesHere.length > 0 && <Notes notes={notesHere.map((x) => x.r)} />}
          {footer}
        </div>
      </article>
      {bilingual && bilingualOn && !selecting && (
        <TranslationPost post={post} blockById={blockById} title={title} email={translateEmail} deepseekKey={deepseekKey} onOpen={onOpen} />
      )}
      {wordTap && (
        <WordCard
          tap={wordTap}
          translateEmail={translateEmail}
          deepseekKey={deepseekKey}
          onReadFromHere={canListen ? (offset) => startSpeech(postId, doc, offset, speechRate) : undefined}
          onClose={() => setWordTap(null)}
        />
      )}
    </>
  )
}

/** 中英对照：紧跟原文帖子的中文译文帖子。联网生成一次后缓存到本地，离线可读 */
function TranslationPost({
  post,
  blockById,
  title,
  email,
  deepseekKey,
  onOpen,
}: {
  post: Post
  blockById: Map<string, Block>
  title?: Block
  email: string
  deepseekKey: string
  onOpen?: () => void
}) {
  const { lb } = useReader()
  const t = useT()
  const source = useMemo(() => postPlainText(post, blockById, title), [post, blockById, title])
  const show = post.segments.length > 0 && needsTranslation(source)
  const [state, setState] = useState<{ kind: 'idle' | 'done' | 'error'; text?: string }>({ kind: 'idle' })
  const [attempt, setAttempt] = useState(0)
  const ref = useRef<HTMLElement>(null)
  const [near, setNear] = useState(false)

  // 滚到附近才开始翻译，避免一打开就把整屏片段全发出去耗额度
  useEffect(() => {
    const el = ref.current
    if (!el || near) return
    const io = new IntersectionObserver(
      (entries) => entries.some((e) => e.isIntersecting) && setNear(true),
      { rootMargin: '600px' },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [near])

  useEffect(() => {
    if (!show || !near) return
    let alive = true
    getTranslation(lb.book.id, source, { email, deepseekKey }).then(
      (text) => alive && setState({ kind: 'done', text }),
      () => alive && setState({ kind: 'error' }),
    )
    return () => {
      alive = false
    }
    // email/key 只影响新生成译文时走哪个引擎，不因改设置重译已缓存的
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show, near, source, lb.book.id, attempt])

  if (!show) return null
  return (
    <article ref={ref} className="post translation-post" aria-label={t('translation')}>
      <div className="post-avatar">
        <Avatar lb={lb} size={36} />
      </div>
      <div className="post-main">
        <header className="post-head">
          <span className="name">{lb.book.meta.title}</span>
          <span className="translation-badge">{t('translation')}</span>
          <time className="stamp">{t('stamp', { n: post.chapter + 1, pct: Math.floor(postProgress(post, lb.index) * 100) })}</time>
        </header>
        <div className={onOpen ? 'post-content clickable' : 'post-content'} onClick={onOpen} lang="zh-CN">
          {state.kind === 'done' ? (
            state.text!.split(/\n{2,}/).map((para, i) => (
              <p key={i} className="seg">
                {para}
              </p>
            ))
          ) : state.kind === 'error' ? (
            <p className="seg translation-status">
              {t('translationFailed')}{' '}
              <button className="link-btn" onClick={() => setAttempt((a) => a + 1)}>
                {t('translationRetry')}
              </button>
            </p>
          ) : (
            <p className="seg translation-status">{t('translating')}</p>
          )}
        </div>
        <div className="post-index">
          {post.index}/{post.total} · {t('translation')}
        </div>
      </div>
    </article>
  )
}

type ActionKey = 'like' | 'reply' | 'repost' | 'bookmark' | 'share'

/** 互动栏按平台原有顺序排列；平台互动栏里没有的动作（书签，卡片皮肤的分享）放进“…”菜单 */
function actionOrder(skin: Skin): ActionKey[] {
  switch (skin) {
    case 'x':
      return ['reply', 'repost', 'like', 'bookmark', 'share']
    case 'weibo':
      return ['repost', 'reply', 'like']
    default:
      return ['like', 'reply', 'repost', 'share']
  }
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
  const t = useT()
  const [open, setOpen] = useState(false)
  const notes = ids.map((id) => lb.book.footnotes[id]).filter(Boolean)
  if (notes.length === 0) return null
  if (!open) {
    return (
      <button className="replies-toggle" onClick={() => setOpen(true)}>
        {t('viewReplies', { n: notes.length })}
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
              <span className="stamp">{t('footnoteN', { n: i + 1 })}</span>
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
  const t = useT()
  const locale = useLocale()
  const name = nickname || t('me')
  return (
    <div className="replies">
      {notes.map((n) => (
        <div key={n.id} className="reply note-reply">
          <UserAvatar name={name} size={24} />
          <div>
            <div className="reply-head">
              <span className="name">{name}</span>
              <span className="stamp">{formatTime(n.updatedAt, locale)}</span>
            </div>
            <p className="seg note-text">{n.note}</p>
            <div className="note-actions">
              <button onClick={() => compose({ record: n })}>{t('edit')}</button>
              <button onClick={() => confirm(t('deleteNoteConfirm')) && void remove([n.id])}>{t('delete')}</button>
            </div>
          </div>
        </div>
      ))}
    </div>
  )
}

function formatTime(time: number, locale: string): string {
  // 旧 WebView 的 Intl 可能不支持 dateStyle/timeStyle，抛错会整页白屏，这里兜底
  try {
    return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(time)
  } catch {
    try {
      return new Date(time).toLocaleString(locale)
    } catch {
      return new Date(time).toLocaleString()
    }
  }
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

/** 点击处在块文本中的位置 [blockId, offset] */
function clickBlockPoint(e: MouseEvent): [string, number] | undefined {
  const d = document as Document & {
    caretRangeFromPoint?: (x: number, y: number) => Range | null
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null
  }
  let node: Node | undefined
  let offset = 0
  const range = d.caretRangeFromPoint?.(e.clientX, e.clientY)
  if (range) {
    node = range.startContainer
    offset = range.startOffset
  } else {
    const pos = d.caretPositionFromPoint?.(e.clientX, e.clientY)
    if (pos) {
      node = pos.offsetNode
      offset = pos.offset
    }
  }
  if (!node || !(e.currentTarget as Element).contains(node)) return undefined
  return domPointToBlock(node, offset)
}

/** 点击处文字在可朗读文本中的偏移；点不到正文文字时返回 undefined */
function clickTextOffset(e: MouseEvent, doc: ReturnType<typeof buildSpeakable>): number | undefined {
  const d = document as Document & {
    caretRangeFromPoint?: (x: number, y: number) => Range | null
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null
  }
  let node: Node | undefined
  let offset = 0
  const range = d.caretRangeFromPoint?.(e.clientX, e.clientY)
  if (range) {
    node = range.startContainer
    offset = range.startOffset
  } else {
    const pos = d.caretPositionFromPoint?.(e.clientX, e.clientY)
    if (pos) {
      node = pos.offsetNode
      offset = pos.offset
    }
  }
  if (!node || !(e.currentTarget as Element).contains(node)) return undefined
  const at = domPointToBlock(node, offset)
  if (!at) return undefined
  return blockOffsetToText(doc, at[0], at[1])
}
