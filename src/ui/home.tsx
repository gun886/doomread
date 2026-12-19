// 首页推荐：从书架上的书里随机抽帖子排成信息流，刷到底引导去关注列表。

import { useCallback, useMemo, useState } from 'react'
import { contactLinks, type ContactLink } from '../app/about'
import { chapterPosts, useLibrary, type LoadedBook } from '../app/library'
import { href } from '../app/router'
import { useSettings } from '../app/settings'
import { chapterOf, postIndexAt, postRange, toAnchor } from '../core/anchor'
import { pickFeed } from '../core/feed'
import type { Post } from '../core/types'
import { useT, type MessageKey } from '../i18n'
import { PinIcon } from './icons'
import { HomeTabs, Layout, TopBar } from './Chrome'
import { CheckinStrip } from './companion'
import { blockMap, isCjkBook } from './labels'
import { EmptyShelf, ImportRow, makeQuoteCard } from './pages'
import { PostCard } from './PostCard'
import { QuoteCardModal } from './quoteCard'
import { ReaderProvider } from './reader'
import { useToast } from './toast'

const FEED_SIZE = 30
const SEED_KEY = 'doomread:feedSeed'

/** 种子存在 sessionStorage：同一次打开里来回切页面，推荐内容不变；重新打开应用换一批 */
function sessionSeed(): number {
  const saved = Number(sessionStorage.getItem(SEED_KEY))
  if (saved) return saved
  return newSeed()
}

function newSeed(): number {
  const seed = (Math.random() * 2 ** 31) | 0 || 1
  sessionStorage.setItem(SEED_KEY, String(seed))
  return seed
}

/** 推荐项记的是全书位置而不是帖子序号：之后改了阅读密度，仍然指向同一段原文 */
interface FeedEntry {
  bookId: string
  chapter: number
  pos: number
}

export function HomePage() {
  const { books, loading, error } = useLibrary()
  const [{ limit }] = useSettings()
  const t = useT()
  // 抽帖子用的种子和当时的密度；之后换密度不重抽（推荐项记的是原文位置，换密度后仍对得上）
  const [pick, setPick] = useState(() => ({ seed: sessionSeed(), limit }))
  const [card, setCard] = useState<{ blob: Blob; title: string } | null>(null)

  const booksKey = books.map((b) => b.book.id).join(',')
  const entries = useMemo((): FeedEntry[] => {
    const byId = new Map(books.map((b) => [b.book.id, b]))
    const feedBooks = books.map((lb) => ({
      id: lb.book.id,
      chapterWeights: lb.book.chapters.map((ch) => ch.blocks.reduce((s, b) => s + b.text.length, 0)),
    }))
    const picks = pickFeed(feedBooks, (id, ch) => chapterPosts(byId.get(id)!, ch, pick.limit), { count: FEED_SIZE, seed: pick.seed })
    return picks.flatMap((p) => {
      const lb = byId.get(p.bookId)!
      const range = postRange(chapterPosts(lb, p.chapter, pick.limit)[p.postIndex], lb.index)
      return range ? [{ bookId: p.bookId, chapter: p.chapter, pos: range[0] }] : []
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- books 的内容由 booksKey 代表
  }, [booksKey, pick])

  const shuffle = () => {
    setPick({ seed: newSeed(), limit })
    window.scrollTo(0, 0)
  }

  const byId = new Map(books.map((b) => [b.book.id, b]))
  return (
    <>
      <TopBar title={t('home')} />
      <Layout>
        <HomeTabs active="home" />
        <CheckinStrip />
        <IntroPost />
        {loading && <div className="empty">{t('loadingShelf')}</div>}
        {error && <div className="empty error">{error}</div>}
        {!loading && books.length === 0 && (
          <>
            <ImportRow />
            <EmptyShelf message={t('feedEmpty')} />
          </>
        )}
        <div className="home-feed">
          {entries.map((e) => {
            const lb = byId.get(e.bookId)
            return lb ? <FeedItem key={`${e.bookId}:${e.pos}`} lb={lb} chapter={e.chapter} pos={e.pos} onCard={(blob) => setCard({ blob, title: lb.book.meta.title })} /> : null
          })}
        </div>
        {entries.length > 0 && (
          <div className="feed-end">
            <div className="feed-end-title">{t('feedEndTitle')}</div>
            <p>{t('feedEndBody', { n: books.length })}</p>
            <a className="wide-btn feed-end-go" href={href.following()}>
              {t('feedEndGo')}
            </a>
            <button className="link-btn" onClick={shuffle}>
              {t('feedShuffle')}
            </button>
          </div>
        )}
      </Layout>
      {card && <QuoteCardModal blob={card.blob} title={card.title} onClose={() => setCard(null)} />}
    </>
  )
}

function FeedItem({ lb, chapter, pos, onCard }: { lb: LoadedBook; chapter: number; pos: number; onCard: (b: Blob) => void }) {
  const [{ limit }] = useSettings()
  const toast = useToast()
  const posts = chapterPosts(lb, chapter, limit)
  const index = postIndexAt(posts, lb.index, pos)
  const post = posts[index]
  const blockById = useMemo(() => blockMap(lb.book.chapters[chapter]), [lb, chapter])

  // 点正文进章节，定位到这条帖子；批注标记跳到批注开头
  const open = useCallback((at: number) => {
    location.hash = href.chapter(lb.book.id, chapterOf(toAnchor(lb.index, at).blockId), at)
  }, [lb])
  const startQuote = useCallback(
    (p: Post) => {
      makeQuoteCard(lb, p.chapter, [p]).then(onCard, (e) => toast(String(e)))
    },
    [lb, onCard, toast],
  )
  if (!post) return null
  return (
    <ReaderProvider lb={lb} jumpTo={open} startQuote={startQuote}>
      <div data-cjk={isCjkBook(lb) || undefined}>
        <PostCard post={post} postIndex={index} blockById={blockById} linkProfile onOpen={() => open(pos)} />
      </div>
    </ReaderProvider>
  )
}

const CONTACT_LABEL: Record<ContactLink['kind'], MessageKey> = {
  instagram: 'contactInstagram',
  website: 'contactWebsite',
  email: 'contactEmail',
  github: 'contactGithub',
}

/** 置顶帖：介绍这个阅读器和作者联系方式，以阅读器自己的账号发出 */
function IntroPost() {
  const t = useT()
  const links = contactLinks()
  return (
    <article className="post pinned intro-post">
      <div className="post-avatar">
        <img className="avatar" src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" width={36} height={36} />
      </div>
      <div className="post-main">
        <header className="post-head">
          <span className="name">doomread</span>
          <span className="stamp pin">
            <PinIcon width={14} height={14} /> {t('introPinned')}
          </span>
        </header>
        <div className="post-text">
          {t('introBody')
            .split('\n\n')
            .map((p, i) => (
              // 第一段是标语，加粗
              <p key={i} className={i === 0 ? 'seg intro-hook' : 'seg'}>
                {p}
              </p>
            ))}
        </div>
        {links.length > 0 && (
          <div className="intro-contact">
            <div className="intro-contact-title">{t('contactTitle')}</div>
            <ul>
              {links.map((l) => (
                <li key={l.kind}>
                  <span className="intro-contact-kind">{t(CONTACT_LABEL[l.kind])}</span>
                  <a href={l.href} target={l.kind === 'email' ? undefined : '_blank'} rel="noopener noreferrer">
                    {l.label}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </article>
  )
}
